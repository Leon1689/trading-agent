import { LedgerStateSchema } from '../../contracts/src/options-ledger.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import { TaskSnapshotSchema } from '../../contracts/src/task-runtime.ts';
import {
  PERSONAL_USD_BOOK,
  StockCostReportSchema,
  type StockCostRequest,
  type StockCostReport,
  type StockCostRow,
} from '../../contracts/src/stock-cost-report.ts';
import { stockCost } from '../../domain/src/stock-cost.ts';
import { summarize } from '../../domain/src/options-ledger.ts';
import { ledgerSourceAccountMismatch } from '../../domain/src/ledger-source.ts';
import { buildWheelBrief } from '../../domain/src/wheel-brief.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { fixed } from '../../domain/src/wheel-brief-values.ts';

interface Sources {
  allowedAccounts: readonly string[];
  ledger(): unknown;
  binding(symbol: string): unknown;
  savedSnapshot(accountId: string, snapshotId?: string): unknown;
}
/** Human-only projection from the current confirmed ledger and an optional immutable local observation.
 * No live account fetch, model context, raw receipts, notes or contact identifiers. */
export function readStockCosts(query: StockCostRequest, sources: Sources): StockCostReport {
  const selection = query.selection;
  const account = selection.accountId;
  const local =
    account === null &&
    sources.allowedAccounts.length === 1 &&
    sources.allowedAccounts[0] === PERSONAL_USD_BOOK;
  if (
    !query.allowedScopes.includes('ledger') ||
    ((!!account || !!query.snapshotId) && !query.allowedScopes.includes('broker'))
  )
    throw new TradingError('SCOPE_DENIED', '请先授权在本机显示对应的账户和账本。', 403);
  if (!account && !local) return { scope: 'NOT_SELECTED', revision: null, selection, rows: [] };
  const id = account ?? PERSONAL_USD_BOOK;
  if (
    !sources.allowedAccounts.includes(id) ||
    account === PERSONAL_USD_BOOK ||
    (!account && query.snapshotId)
  )
    throw new TradingError('ACCOUNT_MISMATCH', '账户不在当前可见范围。', 403);
  const observation = account ? sources.savedSnapshot(account, query.snapshotId) : null;
  const snapshot = observation === null ? null : TaskSnapshotSchema.parse(observation);
  if (
    (query.snapshotId && snapshot?.id !== query.snapshotId) ||
    (snapshot && snapshot.accountId !== account)
  )
    throw new TradingError('ACCOUNT_MISMATCH', '快照与所选账户不符。', 409);
  const raw = LedgerStateSchema.parse(sources.ledger());
  const summary = summarize(raw);
  const broker = new Map<string, NonNullable<StockCostRow['broker']>>();
  if (snapshot)
    for (const position of buildWheelBrief(snapshot, null).holdings) {
      if (position.currency !== 'USD' || (query.symbol && query.symbol !== position.symbol))
        continue;
      broker.set(position.symbol, {
        asOf: snapshot.asOf,
        receivedAt: snapshot.receivedAt,
        shares: position.brokerShares,
        costBasis: position.brokerCostBasis,
        unit: position.brokerCostUnit,
        mode:
          snapshot.mode === 'synthetic'
            ? 'synthetic'
            : snapshot.mode === 'live'
              ? 'live'
              : 'unknown',
      });
    }
  const rows = new Map<string, StockCostRow>();
  const empty = (symbol: string): StockCostRow => ({
    symbol,
    asOf: null,
    throughDate: null,
    lastOptionDate: null,
    status: 'NO_LEDGER',
    cost: null,
    longContracts: null,
    broker: broker.get(symbol) ?? null,
  });
  for (const symbol of broker.keys()) rows.set(symbol, empty(symbol));
  for (const item of summary.rows) {
    if (query.symbol && query.symbol !== item.symbol) continue;
    const binding = sources.binding(item.symbol);
    if (!binding) continue;
    const b = ledgerAccountBindingForSymbol(item.symbol).parse(binding);
    if (b.status !== 'BOUND' || b.accountId !== id || b.currency !== 'USD') continue;
    const row = empty(item.symbol);
    rows.set(item.symbol, row);
    if (b.ledgerRevision !== raw.revision) {
      row.status = 'REBIND';
      continue;
    }
    if (ledgerSourceAccountMismatch(raw, item.symbol, id)) {
      row.status = 'REVIEW_SOURCE';
      continue;
    }
    if (!item.positionKnown || item.nominalTotal === null || item.shares === null) continue;
    if (
      !item.openingCoverage ||
      item.openingCoverageAudit.status !== 'DECLARED_NO_RECORDED_OVERLAP'
    ) {
      row.status = 'COVERAGE_REQUIRED';
      continue;
    }
    row.asOf = item.asOf;
    row.throughDate = item.openingCoverage.throughDate;
    row.lastOptionDate = raw.trades
      .filter((t) => t.symbol === item.symbol)
      .reduce<string | null>((day, t) => {
        const date = t.closeEvidence?.asOf ?? t.date;
        return !day || date > day ? date : day;
      }, item.longOptions?.asOf ?? null);
    row.cost = stockCost(
      {
        shares: String(item.shares),
        currency: 'USD',
        nominalCost: String(item.nominalTotal),
        optionCash: {
          openingNet: String(item.openingNetPremium),
          shortSales: String(item.grossPremium),
          shortBuybacks: String(item.buyback),
          longBuys: String(item.longOptions?.buys ?? 0),
          longSales: String(item.longOptions?.sales ?? 0),
          optionFees: String(item.fees),
        },
      },
      'PERSONAL_LEDGER',
    );
    if (fixed(row.cost.netPremium) !== fixed(item.netPremium))
      throw new TradingError('LEDGER_CONFLICT', '现金流与账本不一致。', 409);
    row.longContracts = item.longOptions?.contracts ?? 0;
    row.status =
      row.broker && fixed(row.broker.shares) !== fixed(row.cost.shares)
        ? 'QUANTITY_MISMATCH'
        : item.shares === 0
          ? 'NO_SHARES'
          : 'READY';
  }
  return StockCostReportSchema.parse({
    scope: local ? 'LOCAL_ONLY' : 'ACCOUNT',
    selection,
    revision: raw.revision,
    rows: [...rows.values()].sort((a, b) => a.symbol.localeCompare(b.symbol)),
  });
}
