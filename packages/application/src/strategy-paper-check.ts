import type { AccountReadService } from './accounts.ts';
import type { AccountDocument, AccountSnapshot } from '../../domain/src/accounts.ts';
import { snapshotDetailsMatch } from '../../domain/src/accounts.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { sourceTime } from '../../domain/src/value-account.ts';
import type { ExecutionCapture } from '../../domain/src/strategy-paper-check.ts';
import { checkStrategyHistory } from '../../domain/src/strategy-paper-check.ts';
import { AccountSessionEvidenceSchema } from '../../contracts/src/account-activity.ts';
import type { ArenaDetail, ArenaRun } from '../../contracts/src/strategy-arena.ts';
import { PaperCheckResultSchema } from '../../contracts/src/strategy-paper-check.ts';
import type {
  PaperCheckRequest,
  PaperCheckResult,
} from '../../contracts/src/strategy-paper-check.ts';

export interface SavedPaperContext {
  selectedAccountId?: string;
  signal?: AbortSignal;
  saved?: Pick<AccountReadService, 'listSnapshots' | 'getSnapshot'>;
}
function unavailable(): never {
  throw new TradingError(
    'PAPER_EVIDENCE_UNAVAILABLE',
    '没有可核对的 IBKR PAPER 成交快照，请在持仓简报中核对账户和快照。',
    409,
  );
}
// Only use records the current viewer can already see. Do not expose other runs or account labels.
function* otherClaims(
  visible: readonly ArenaRun[],
  accountId: string,
  versionId: string,
  signal?: AbortSignal,
): Generator<string> {
  for (const run of visible) {
    signal?.throwIfAborted();
    if (
      run.kind !== 'SIMULATION' ||
      run.dataAuthority !== 'USER_IMPORTED_RECORDS' ||
      run.versionId === versionId ||
      (run.importedAccountLabel ?? run.reconciliation?.accountLabel) !== accountId
    )
      continue;
    for (const trade of run.trades) if (trade.executionId) yield trade.executionId;
  }
}
export function compareSavedPaper(
  detail: ArenaDetail,
  query: PaperCheckRequest,
  scopes: readonly string[],
  ctx: SavedPaperContext,
  now: number,
  visible: readonly ArenaRun[] = [],
): PaperCheckResult {
  const { accountId } = query;
  ctx.signal?.throwIfAborted();
  if (
    ctx.selectedAccountId !== accountId ||
    !ctx.saved ||
    !['broker', 'portfolio', 'compute'].every((s) => scopes.includes(s))
  )
    throw new TradingError('SCOPE_DENIED', '请先选择对应账户并允许只读账户、私人研究和计算。', 403);
  if (
    detail.row.kind !== 'SIMULATION' ||
    detail.row.dataAuthority !== 'USER_IMPORTED_RECORDS' ||
    detail.row.currency !== 'USD' ||
    !detail.reconciliation ||
    detail.reconciliation.accountLabel !== accountId ||
    !detail.trades.length ||
    detail.trades.some(
      (t) => !t.executionId || t.priceCents === undefined || t.feeCents === undefined,
    )
  )
    throw new TradingError(
      'PAPER_EVIDENCE_SCOPE',
      '所选期间须有该 PAPER 账户的美元仿真成交及内部核对记录。',
      409,
    );
  const actor = { actor: 'human', signal: ctx.signal, allowedScopes: scopes } as const;
  // Only the newest saved observation may anchor a review. History is a separate, explicit request.
  const rows = ctx.saved
    .listSnapshots({ limit: 200, offset: 0 }, actor)
    .filter((x) => x.accountId === accountId)
    .map((header) => {
      const received = sourceTime(header.receivedAt);
      if (
        received === null ||
        received > now ||
        !Number.isFinite(now) ||
        typeof header.id !== 'string' ||
        typeof header.receivedAt !== 'string' ||
        header.immutable !== true ||
        !Number.isSafeInteger(header.revision) ||
        typeof header.revision !== 'number' ||
        header.revision <= 0
      )
        unavailable();
      return { id: header.id, revision: header.revision, receivedAt: header.receivedAt, received };
    })
    .sort((a, b) => b.received - a.received);
  const latest = rows[0];
  if (!latest || rows.length > 200 || latest.received === rows[1]?.received) unavailable();
  if (
    query.history &&
    (query.history.snapshotId !== latest.id || query.history.snapshotRevision !== latest.revision)
  )
    unavailable();
  const selected = query.history ? rows : [latest];
  const snapshots = new Set<string>();
  const captures: ExecutionCapture[] = [];
  let totalRows = 0;
  for (const [index, header] of selected.entries()) {
    ctx.signal?.throwIfAborted();
    if (snapshots.has(header.id) || selected[index - 1]?.received === header.received)
      unavailable();
    snapshots.add(header.id);
    const snapshot = ctx.saved.getSnapshot({ id: header.id, accountId }, actor);
    const capture = readExecutions(snapshot, accountId, header);
    totalRows += capture.rows.length;
    if (totalRows > 100000) unavailable();
    captures.push(capture);
  }
  ctx.signal?.throwIfAborted();
  const { result, onlyEarlier } = checkStrategyHistory(
    detail.trades,
    detail.reconciliation.instruments,
    captures,
    detail.row.currency,
    otherClaims(visible, accountId, detail.row.versionId, ctx.signal),
  );
  return PaperCheckResultSchema.parse({
    accountId,
    selectionRevision: query.selectionRevision,
    basis: query.history ? 'SAVED_PAPER_EXECUTIONS' : 'RECENT_PAPER_EXECUTIONS',
    snapshotId: latest.id,
    snapshotRevision: latest.revision,
    receivedAt: latest.receivedAt,
    ...(query.history
      ? {
          history: {
            snapshots: captures.length,
            oldestReceivedAt: selected.at(-1)?.receivedAt,
            onlyEarlier,
          },
        }
      : {}),
    ...result,
  });
}
function readExecutions(
  snapshot: AccountSnapshot,
  accountId: string,
  header: { id: string; revision: number; receivedAt: string; received: number },
): ExecutionCapture {
  const data = snapshot.data;
  const session = AccountSessionEvidenceSchema.safeParse(data.brokerSession).data;
  const observed = sourceTime(session?.observedAt);
  if (
    snapshot.accountId !== accountId ||
    snapshot.immutable !== true ||
    snapshot.id !== header.id ||
    snapshot.revision !== header.revision ||
    snapshot.receivedAt !== header.receivedAt ||
    snapshot.source !== 'ibkr' ||
    snapshot.mode !== 'live' ||
    snapshot.accessMode !== 'READ_ONLY' ||
    snapshot.inputAuthority !== 'BROKER_REPORTED' ||
    snapshot.environment !== 'PAPER' ||
    data.accountId !== accountId ||
    !session?.selected ||
    !session.isPaper ||
    session.accountId !== accountId ||
    observed === null ||
    observed > header.received ||
    !Array.isArray(data.executions) ||
    data.executions.length > 100000 ||
    snapshot.missing.some(
      (x) =>
        x.startsWith('executions_unavailable') ||
        x.startsWith('ibkr_session_') ||
        x === 'executions_truncated' ||
        x === 'unattributed_executions_excluded' ||
        x === 'orders_and_fills_not_requested',
    ) ||
    !snapshotDetailsMatch(accountId, data)
  )
    unavailable();
  const executions: AccountDocument[] = [];
  for (const row of data.executions) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || row.accountId !== accountId)
      unavailable();
    executions.push(row);
  }
  return { rows: executions, receivedAt: header.received };
}
