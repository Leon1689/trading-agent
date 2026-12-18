import { snapshotInstant } from './snapshot-consolidation.ts';
import { doc, rows, text } from './wheel-brief-values.ts';
import {
  assetKind,
  assetSignature,
  balance,
  exact,
  fxKey,
  nativeUnits,
} from './asset-valuation.ts';
import type {
  ComparisonIssue,
  SecurityLink,
  SecurityReference,
  ValuedAccount,
  ValuedPosition,
} from './asset-valuation.ts';
import type { TaskAccountSnapshot, TaskDocument } from './trading-task-ports.ts';

export interface ValuationContext {
  now: number;
  origin: 'SNAPSHOT' | 'STATEMENT';
  baseCurrency: string;
  rates: ReadonlyMap<string, bigint>;
  links: ReadonlyMap<string, SecurityLink>;
  references: ReadonlyMap<string, SecurityReference | null>;
  usedRates: Set<string>;
  usedLinks: Set<string>;
}
export interface ValuationGroup {
  assetClass: ValuedPosition['assetClass'];
  signature: string;
  quantity: bigint;
  converted: bigint;
  accounts: Set<string>;
  symbols: Set<string>;
}
export function keyOf(id: string, instrumentId: string): string {
  return JSON.stringify([id, instrumentId]);
}

/** Never silently discard sub-millisecond differences when comparing source instants. */
export function sourceTime(stamp: unknown): number | null {
  if (typeof stamp !== 'string' || /\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(stamp)) return null;
  return snapshotInstant(stamp);
}
export function inconsistentRowTime(
  row: Readonly<Record<string, unknown>>,
  asOf: number | null,
): boolean {
  return ['asOf', 'valuedAt', 'valuationAt', 'valuationTime', 'marketValueAsOf', 'cashAsOf'].some(
    (key) => row[key] !== undefined && (asOf === null || sourceTime(row[key]) !== asOf),
  );
}

export function valueAccount(
  snapshot: TaskAccountSnapshot,
  context: ValuationContext,
  groups: Map<string, ValuationGroup>,
): { account: ValuedAccount; cash: bigint; positions: bigint } {
  const { accountId, data, source, receivedAt, asOf } = snapshot;
  const time = sourceTime(asOf);
  const received = sourceTime(receivedAt);
  const issues = new Set<ComparisonIssue>();
  if (
    time === null ||
    received === null ||
    received < time ||
    received > context.now ||
    inconsistentRowTime(data, time)
  )
    issues.add('TIME');
  const coverage = doc(data.coverage);
  if (
    !snapshot.immutable ||
    !source?.trim() ||
    data.accountId !== accountId ||
    snapshot.missing?.length ||
    coverage.positionsComplete !== true ||
    coverage.cashComplete !== true ||
    coverage.accountAtomic !== true ||
    !Array.isArray(data.positions) ||
    !Array.isArray(data.cash) ||
    !data.cash.length
  )
    issues.add('COVERAGE');
  function convert(row: TaskDocument, code: string | null, amount: bigint | null): bigint | null {
    if (row.accountId !== undefined && row.accountId !== accountId) issues.add('SNAPSHOT_SET');
    if (inconsistentRowTime(row, time)) {
      issues.add('TIME');
      return null;
    }
    if (time === null || !code || amount === null || !source?.trim()) return null;
    if (code === context.baseCurrency) return amount * 1000000000000n;
    const key = fxKey(code, time);
    const rate = context.rates.get(key);
    if (rate === undefined) {
      issues.add('FX');
      return null;
    }
    context.usedRates.add(key);
    return amount * rate;
  }
  const codes = new Set<string>();
  let cash = 0n;
  const balances = rows(data.cash).map((row) => {
    const currency = text(row.currency);
    const amount = nativeUnits(row.cash);
    if (amount === null || !currency) issues.add('CASH');
    if (currency) {
      if (codes.has(currency)) issues.add('DUPLICATE_ROW');
      codes.add(currency);
    }
    const converted = convert(row, currency, amount);
    if (converted !== null) cash += converted;
    return {
      currency,
      amount: amount === null ? null : exact(amount, 8),
      converted: converted === null ? null : exact(converted),
    };
  });
  let positions = 0n;
  const instruments = new Set<string>();
  const holdings = rows(data.positions).map((row): ValuedPosition => {
    const instrumentId = text(row.instrumentId)!;
    const assetClass = assetKind(row);
    const symbol = text(row.symbol);
    const currency = text(row.currency);
    const quantity = nativeUnits(row.quantity);
    const marketValue = nativeUnits(row.marketValue);
    if (instruments.has(instrumentId)) issues.add('DUPLICATE_ROW');
    instruments.add(instrumentId);
    if (!currency || !codes.has(currency)) issues.add('CASH');
    if (!instrumentId || quantity === null || marketValue === null || !currency)
      issues.add('POSITION');
    const converted = convert(row, currency, marketValue);
    if (converted !== null) positions += converted;
    const key = keyOf(accountId, instrumentId);
    const link = context.links.get(key);
    if (link) context.usedLinks.add(key);
    const ref = context.references.get(keyOf(snapshot.id, instrumentId));
    // A malformed, stale or conflicting provider identity cannot be repaired by a declaration.
    const verified =
      ref && ref.instrumentId === instrumentId && time !== null && sourceTime(ref.asOf) === time
        ? ref
        : null;
    const binding = ref === undefined ? link : verified;
    if (verified && link && link.assetId !== verified.assetId) issues.add('CONFLICT');
    const signature = assetSignature(row, context.origin);
    if (!binding) issues.add('IDENTITY');
    if (!signature) issues.add('POSITION');
    if (binding && signature) {
      const group = groups.get(binding.assetId) ?? {
        assetClass,
        signature,
        quantity: 0n,
        converted: 0n,
        accounts: new Set<string>(),
        symbols: new Set<string>(),
      };
      if (group.signature !== signature) issues.add('CONFLICT');
      if (group.accounts.has(accountId)) issues.add('AMBIGUOUS_ASSET');
      group.accounts.add(accountId);
      if (symbol) group.symbols.add(symbol);
      if (quantity !== null) group.quantity += quantity;
      if (converted !== null) group.converted += converted;
      groups.set(binding.assetId, group);
    }
    return {
      instrumentId,
      symbol,
      assetClass,
      currency,
      quantity: quantity === null ? null : exact(quantity, 8),
      marketValue: marketValue === null ? null : exact(marketValue, 8),
      converted: converted === null ? null : exact(converted),
      assetId: binding?.assetId ?? null,
      identitySource: binding?.source ?? null,
      authority: verified ? 'SNAPSHOT' : binding ? 'DECLARED' : 'UNRESOLVED',
    };
  });
  return {
    account: {
      accountId,
      snapshotId: snapshot.id,
      custodyAccountId: text(data.custodyAccountId),
      source,
      asOf,
      receivedAt,
      cash: balances,
      positions: holdings,
      totals: issues.size ? null : balance(cash, positions),
      issues: [...issues],
    },
    cash,
    positions,
  };
}
