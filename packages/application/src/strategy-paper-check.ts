import type { AccountReadService } from './accounts.ts';
import type { AccountDocument } from '../../domain/src/accounts.ts';
import { snapshotDetailsMatch } from '../../domain/src/accounts.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { checkStrategyTrades } from '../../domain/src/strategy-paper-check.ts';
import { AccountSessionEvidenceSchema } from '../../contracts/src/account-activity.ts';
import type { ArenaDetail } from '../../contracts/src/strategy-arena.ts';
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
export function compareSavedPaper(
  detail: ArenaDetail,
  query: PaperCheckRequest,
  scopes: readonly string[],
  ctx: SavedPaperContext,
  now: number,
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
  // The first page is a bounded local observation. Do not fall back to an older
  // snapshot after seeing a newer, incomplete or contradictory one.
  const rows = ctx.saved
    .listSnapshots({ limit: 200, offset: 0 }, actor)
    .filter((x) => x.accountId === accountId);
  if (
    rows.some((x) => typeof x.receivedAt !== 'string' || !Number.isFinite(Date.parse(x.receivedAt)))
  )
    unavailable();
  const [first, next] = rows.sort(
    (a, b) => Date.parse(String(b.receivedAt)) - Date.parse(String(a.receivedAt)),
  );
  if (
    !first ||
    typeof first.id !== 'string' ||
    typeof first.receivedAt !== 'string' ||
    first.immutable !== true ||
    (next && Date.parse(String(next.receivedAt)) === Date.parse(first.receivedAt))
  )
    unavailable();
  ctx.signal?.throwIfAborted();
  const snapshot = ctx.saved.getSnapshot({ id: first.id, accountId }, actor);
  const data = snapshot.data;
  const session = AccountSessionEvidenceSchema.safeParse(data.brokerSession).data;
  const received = Date.parse(first.receivedAt);
  if (
    snapshot.accountId !== accountId ||
    snapshot.immutable !== true ||
    snapshot.id !== first.id ||
    snapshot.revision !== first.revision ||
    snapshot.receivedAt !== first.receivedAt ||
    snapshot.source !== 'ibkr' ||
    snapshot.mode !== 'live' ||
    snapshot.accessMode !== 'READ_ONLY' ||
    snapshot.inputAuthority !== 'BROKER_REPORTED' ||
    snapshot.environment !== 'PAPER' ||
    data.accountId !== accountId ||
    !session?.selected ||
    !session.isPaper ||
    session.accountId !== accountId ||
    Date.parse(session.observedAt) > received ||
    !Number.isFinite(now) ||
    received > now ||
    !Array.isArray(data.executions) ||
    data.executions.length > 100000 ||
    snapshot.missing.some(
      (x) => x.startsWith('executions_unavailable') || x.startsWith('ibkr_session_'),
    ) ||
    !snapshotDetailsMatch(accountId, data)
  )
    unavailable();
  const executions: AccountDocument[] = [];
  for (const row of data.executions) {
    if (
      !row ||
      typeof row !== 'object' ||
      Array.isArray(row) ||
      row.accountId !== accountId ||
      !snapshotDetailsMatch(accountId, { executions: [row.raw] })
    )
      unavailable();
    executions.push(row);
  }
  ctx.signal?.throwIfAborted();
  return PaperCheckResultSchema.parse({
    ...query,
    basis: 'RECENT_PAPER_EXECUTIONS',
    snapshotId: first.id,
    snapshotRevision: snapshot.revision,
    receivedAt: first.receivedAt,
    ...checkStrategyTrades(
      detail.trades,
      detail.reconciliation.instruments,
      executions,
      detail.row.currency,
      received,
    ),
  });
}
