import { longOptionNet } from './long-options.ts';
import type { LedgerTrade } from './options-ledger-types.ts';
import type { CashReconciliationRow } from './cash-reconciliation.ts';
import type {
  ReconciliationBinding,
  LedgerComparisonView,
  ReconciliationSnapshot,
  ReconciliationErrorFactory,
} from './reconciliation.ts';
import {
  formatReconciliationDecimal as format,
  parseReconciliationDecimal as exact,
} from './reconciliation.ts';
import { inspectOpeningCoverage } from './ledger-opening-coverage.ts';
import { ledgerTradeSources } from './ledger-source.ts';

import type {
  OpeningComparison,
  EventComparison,
  StatementLink,
  CashCoverage,
} from './reconciliation-records.ts';
type LedgerPart = Pick<
  EventComparison,
  'kind' | 'eventId' | 'day' | 'side' | 'quantity' | 'units' | 'netUsd' | 'contractRef'
>;
const money = (cents: bigint): string => format(cents * 1000000n);
function parts(t: LedgerTrade, contractRefs: Map<string, string>): LedgerPart[] {
  const out: LedgerPart[] = [];
  const open = t.openEvidence;
  const close = t.closeEvidence;
  const assignment = t.assignment;
  const contractRef = contractRefs.get(t.id) ?? null;
  if (open)
    out.push({
      kind: 'OPTION_OPEN',
      eventId: open.source.eventId,
      day: open.asOf,
      side: 'SELL',
      quantity: String(open.contracts),
      units: 'CONTRACTS',
      netUsd: money(BigInt(open.grossCents) - BigInt(open.feesCents)),
      contractRef,
    });
  if (close)
    out.push({
      kind: 'OPTION_CLOSE',
      eventId: close.source.eventId,
      day: close.asOf,
      side: 'BUY',
      quantity: String(close.contracts),
      units: 'CONTRACTS',
      netUsd: money(-BigInt(close.buybackCents) - BigInt(close.closingFeesCents)),
      contractRef: contractRefs.get(close.sourceTradeId) ?? null,
    });
  if (assignment?.deliveryEvidence) {
    const side = t.strategy === 'CSP' ? 'BUY' : 'SELL';
    const gross = BigInt(assignment.shares) * BigInt(assignment.strikeCents);
    out.push({
      kind: 'DELIVERY',
      eventId: assignment.deliveryEvidence.eventId,
      day: assignment.date,
      side,
      quantity: String(assignment.shares),
      units: 'SHARES',
      netUsd: money((side === 'BUY' ? -gross : gross) - BigInt(assignment.stockFeesCents)),
      contractRef,
    });
  }
  return out;
}
function verifyLink(
  entry: EventComparison,
  link: StatementLink,
  stock: string,
  accountId: string,
  fill: Record<string, unknown> | undefined,
  booking: CashReconciliationRow['events'][number] | undefined,
): void {
  const issues = entry.issues;
  const delivery = entry.kind === 'DELIVERY';
  entry.link = link;
  if (delivery && link.instrumentId !== stock) issues.push('CONTRACT_MISMATCH');
  if (!delivery && link.instrumentId === stock) issues.push('CONTRACT_MISMATCH');
  if (
    !booking ||
    booking.status !== 'INCLUDED' ||
    booking.accountId !== accountId ||
    booking.currency !== 'USD'
  )
    issues.push('CASH_EVENT_UNVERIFIED');
  else {
    if (booking.kind !== 'TRADE' && !(delivery && booking.kind === 'CORPORATE_ACTION'))
      issues.push('CASH_KIND_MISMATCH');
    entry.bookedNet = booking.netAmount;
    if (exact(booking.netAmount) !== exact(entry.netUsd)) issues.push('BOOKED_NET_MISMATCH');
  }
  if (link.executionId || !delivery) {
    if (
      !fill ||
      (fill.status !== 'LINKED' && fill.status !== 'UNLINKED_ORDER_REF') ||
      (exact(fill.price) ?? -1n) < 0n ||
      fill.accountId !== accountId ||
      fill.currency !== 'USD'
    )
      issues.push('EXECUTION_UNVERIFIED');
    else {
      if (fill.instrumentId !== link.instrumentId || fill.side !== entry.side)
        issues.push('EXECUTION_IDENTITY_MISMATCH');
      if (exact(fill.quantity) !== exact(entry.quantity)) issues.push('EXECUTION_UNITS_MISMATCH');
      const net = exact(fill.netAmount);
      entry.executionNet = net === null ? null : format(net);
      if (net === null) issues.push('EXECUTION_NET_UNKNOWN');
      else if (net !== exact(entry.netUsd)) issues.push('EXECUTION_NET_MISMATCH');
    }
  }
  entry.status = issues.some((s) => s.endsWith('MISMATCH'))
    ? 'DIFFERENCE'
    : issues.length
      ? 'UNRESOLVED'
      : 'MATCH_DECLARED';
}
/** A statement mapping is a human assertion about the exact event and units.
 * Dates, equal amounts and similar symbols cannot establish an identity. */
export function compareLedgerEvents(input: {
  ledger: LedgerComparisonView;
  bindings: ReconciliationBinding[];
  accountId: string;
  executions: Record<string, unknown>[];
  cash: CashReconciliationRow[];
  coverage: CashCoverage[];
  links: StatementLink[];
  fail: ReconciliationErrorFactory;
}): { openings: OpeningComparison[]; events: EventComparison[] } {
  const { ledger, accountId, fail } = input;
  const statements = new Map(input.links.map((link) => [link.ledgerEventId, link]));
  const bookings = new Map(
    input.cash
      .filter((row) => row.currency === 'USD')
      .flatMap((row) => row.events.map((event) => [event.eventId, event] as const)),
  );
  const fills = new Map(
    input.executions
      .filter((row) => typeof row.executionId === 'string')
      .map((row) => [row.executionId, row]),
  );
  const events: EventComparison[] = [];
  const openings: OpeningComparison[] = [];
  const sources = new Set<string>();
  const trades = new Map<string, LedgerTrade[]>();
  const refs = new Map<string, string>();
  const ids = new Set<string>();
  for (const t of ledger.trades ?? []) {
    if (ids.has(t.id)) throw fail('LEDGER_RECORD_INVALID', '账本交易编号重复。', 409);
    ids.add(t.id);
    if (t.openEvidence) refs.set(t.id, t.openEvidence.contractRef);
    const group = trades.get(t.symbol);
    if (group) group.push(t);
    else trades.set(t.symbol, [t]);
  }
  for (const { symbol, instrumentId } of input.bindings) {
    const position = ledger.positions[symbol];
    if (!position) continue;
    const list = trades.get(symbol) ?? [];
    const audit = inspectOpeningCoverage(symbol, position.openingCoverage, list);
    let unmappedTrades = 0;
    let total = 0n;
    for (const t of list) {
      const recorded = ledgerTradeSources(t);
      if (recorded.some((x) => x.accountId !== accountId))
        throw fail('ACCOUNT_MISMATCH', '该标的包含其他账户的实际来源，请先核对账户归属。', 409);
      if (!recorded.length) unmappedTrades++;
      total += BigInt(t.grossCents) - BigInt(t.buybackCents) - BigInt(t.feesCents);
      for (const part of parts(t, refs))
        record(part, t.id, recorded.find((s) => s.eventId === part.eventId)?.sourceRef ?? '');
    }
    for (const row of ledger.longOptionEvents ?? []) {
      if (row.symbol !== symbol) continue;
      if (row.source.accountId !== accountId)
        throw fail('ACCOUNT_MISMATCH', '买入期权来源与所选账户不符。', 409);
      if (position.openingCoverage && row.asOf <= position.openingCoverage.throughDate)
        throw fail('LEDGER_RECORD_INVALID', '买入期权与期初已覆盖的现金流重叠。', 409);
      const net = longOptionNet(row);
      total += net;
      const expiry = row.side === 'EXPIRE';
      if (expiry && statements.has(row.source.eventId))
        throw fail('LEDGER_RECORD_INVALID', '无价值到期不可关联成交或现金。', 409);
      record(
        {
          kind: expiry ? 'LONG_EXPIRY' : row.side === 'BUY_OPEN' ? 'LONG_OPEN' : 'LONG_CLOSE',
          side: expiry ? 'NONE' : row.side === 'BUY_OPEN' ? 'BUY' : 'SELL',
          day: row.asOf,
          units: 'CONTRACTS',
          quantity: String(row.contracts),
          netUsd: money(net),
          contractRef: row.contractRef,
          eventId: row.source.eventId,
        },
        row.source.eventId,
        row.source.sourceRef,
      );
    }
    function record(part: LedgerPart, tradeId: string, sourceRef: string): void {
      if (sources.has(part.eventId))
        throw fail('LEDGER_RECORD_INVALID', '同一账户的账本证据编号被重复使用。', 409);
      sources.add(part.eventId);
      const entry: EventComparison = {
        ...part,
        tradeId,
        sourceRef,
        symbol,
        status: 'NOT_LINKED',
        issues: [],
        link: null,
        bookedNet: null,
        executionNet: null,
      };
      const link = statements.get(part.eventId);
      if (link) {
        if (audit.status !== 'DECLARED_NO_RECORDED_OVERLAP' && part.kind !== 'DELIVERY')
          entry.issues.push('OPENING_UNVERIFIED');
        if (input.coverage.find((x) => x.currency === 'USD')?.status !== 'MATCH_DECLARED')
          entry.issues.push('CASH_COVERAGE_UNVERIFIED');
        verifyLink(
          entry,
          link,
          instrumentId,
          accountId,
          fills.get(link.executionId),
          bookings.get(link.cashEventId),
        );
        statements.delete(part.eventId);
      }
      events.push(entry);
    }
    openings.push({
      symbol,
      throughDate: position.openingCoverage?.throughDate ?? null,
      ...audit,
      unmappedTrades,
      openingNet:
        position.openingNetCents === undefined ? null : money(BigInt(position.openingNetCents)),
      recordedNet: ledger.trades ? money(total) : null,
    });
  }
  if (statements.size)
    throw fail('LEDGER_EVENT_NOT_FOUND', '关联编号不属于本次确认的账户、标的和账本版本。', 409);
  return { openings, events };
}
export function cashCoverage(
  snapshot: ReconciliationSnapshot,
  cash: CashReconciliationRow[],
): CashCoverage[] {
  const observations = snapshot.data.cash ?? [];
  const currencies = new Set([
    ...observations.map((row) => row.currency ?? null),
    ...cash.map((row) => row.currency),
  ]);
  return [...currencies].map((currency) => {
    const rows = observations.filter((row) => (row.currency ?? null) === currency);
    const row =
      rows.length === 1 && (!rows[0]?.accountId || rows[0]?.accountId === snapshot.accountId)
        ? rows[0]
        : undefined;
    const checked = cash.find((r) => r.currency === currency);
    const isDifferent = !!(
      snapshot.asOf &&
      row?.asOf &&
      Date.parse(snapshot.asOf) !== Date.parse(row.asOf)
    );
    const present = (value: unknown): string | null => {
      const n = exact(value);
      return n === null ? null : format(n);
    };
    return {
      currency,
      observedCash: present(row?.cash),
      settledCash: present(row?.settledCash),
      at: row?.asOf ?? null,
      status:
        !currency || (!row && rows.length > 0)
          ? 'AMBIGUOUS_CURRENCY'
          : isDifferent
            ? 'CLOSING_TIME_MISMATCH'
            : (checked?.status ?? 'NO_STATEMENT'),
    };
  });
}
