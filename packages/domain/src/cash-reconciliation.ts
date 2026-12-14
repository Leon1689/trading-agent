export interface CashMovement {
  eventId: string;
  accountId: string;
  currency: string;
  at: string;
  netAmount: string;
  kind:
    | 'TRADE'
    | 'DEPOSIT'
    | 'WITHDRAWAL'
    | 'DIVIDEND'
    | 'INTEREST'
    | 'FEE'
    | 'TAX'
    | 'FX_LEG'
    | 'CORPORATE_ACTION'
    | 'OTHER';
  sourceRef: string;
}
export interface CashEvidence {
  currency: string;
  opening: { balance: string; asOf: string; sourceRef: string };
  basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS';
  declaredComplete: boolean;
  events: CashMovement[];
}
export interface CashBalanceObservation {
  settledCash?: string | number | null;
  accountId?: string | null;
  currency?: string | null;
  cash?: string | number | null;
  asOf?: string | null;
  semantic?: string | null;
}
export interface CashReconciliationRow {
  currency: string;
  status: 'MATCH_DECLARED' | 'DIFFERENCE_DECLARED' | 'UNVERIFIED' | 'UNRESOLVED';
  authority: 'USER_DECLARED_EVIDENCE';
  basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS';
  opening: CashEvidence['opening'];
  closingAt: string | null;
  declaredComplete: boolean;
  observedCash: string | null;
  netMovements: string | null;
  expectedCash: string | null;
  difference: string | null;
  inputCount: number;
  uniqueCount: number;
  duplicateCount: number;
  issues: string[];
  events: Array<
    CashMovement & {
      occurrences: number;
      status: 'INCLUDED' | 'UNRESOLVED';
      issues: string[];
      observations: CashMovement[];
    }
  >;
}
const scale = 100_000_000n;
function money(value: unknown): bigint | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (!/^-?\d{1,14}(?:\.\d{1,8})?$/.test(text)) return null;
  const [whole = '0', fraction = ''] = text.replace(/^-/, '').split('.');
  const absolute = BigInt(whole) * scale + BigInt(fraction.padEnd(8, '0'));
  return text.startsWith('-') ? -absolute : absolute;
}
function format(value: bigint): string {
  const absolute = value < 0n ? -value : value;
  const fraction = String(absolute % scale)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return `${value < 0n ? '-' : ''}${absolute / scale}${fraction ? '.' + fraction : ''}`;
}
function instant(value: unknown): number | null {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    )
  )
    return null;
  const day = value.slice(0, 10);
  const calendar = new Date(day);
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== day)
    return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
function sameEvent(left: CashMovement, right: CashMovement): boolean {
  return (
    left.accountId === right.accountId &&
    left.currency === right.currency &&
    (left.at === right.at ||
      (instant(left.at) !== null && instant(left.at) === instant(right.at))) &&
    money(left.netAmount) === money(right.netAmount) &&
    left.kind === right.kind &&
    left.sourceRef === right.sourceRef
  );
}
/** Statement arithmetic only. Neither completeness nor an available trading balance is inferred. */
export function reconcileCash(
  accountId: string,
  evidence: CashEvidence,
  observations: readonly CashBalanceObservation[],
  now: number,
  snapshotAsOf?: string | null,
): CashReconciliationRow {
  const issues: string[] = [];
  const matches = observations.filter((row) => row.currency === evidence.currency);
  const balance =
    matches.length === 1 && (matches[0]?.accountId == null || matches[0]?.accountId === accountId)
      ? matches[0]
      : undefined;
  if (!balance && matches.length === 1) issues.push('CASH_BALANCE_ACCOUNT_MISMATCH');
  if (matches.length !== 1) issues.push('CASH_BALANCE_MISSING_OR_AMBIGUOUS');
  if (balance && balance.semantic !== 'broker_cash_balance_not_csp_available_cash')
    issues.push('CASH_BALANCE_BASIS_UNKNOWN');
  const openAt = instant(evidence.opening.asOf);
  const closeAt = instant(balance?.asOf);
  if (
    openAt === null ||
    closeAt === null ||
    openAt >= closeAt ||
    closeAt > now ||
    !Number.isFinite(now)
  )
    issues.push('CASH_PERIOD_UNVERIFIED');
  if (snapshotAsOf != null && (instant(snapshotAsOf) === null || instant(snapshotAsOf) !== closeAt))
    issues.push('CLOSING_TIME_MISMATCH');
  const opening = money(evidence.opening.balance);
  const observed = money(balance?.cash);
  if (opening === null || observed === null) issues.push('CASH_AMOUNT_UNVERIFIED');
  const groups = new Map<string, CashMovement[]>();
  for (const event of evidence.events)
    groups.set(event.eventId, [...(groups.get(event.eventId) ?? []), event]);
  let total = 0n;
  const events: CashReconciliationRow['events'] = [];
  for (const [id, group] of groups) {
    const first = group[0];
    if (!first) continue;
    const reasons: string[] = [];
    if (!id.trim() || group.some((row) => !sameEvent(first, row)))
      reasons.push('CASH_EVENT_ID_CONFLICT');
    if (first.accountId !== accountId) reasons.push('CASH_EVENT_ACCOUNT_MISMATCH');
    if (first.currency !== evidence.currency) reasons.push('CASH_EVENT_CURRENCY_MISMATCH');
    const time = instant(first.at);
    const amount = money(first.netAmount);
    if (time === null || openAt === null || closeAt === null || time <= openAt || time > closeAt)
      reasons.push('CASH_EVENT_OUTSIDE_PERIOD');
    if (amount === null) reasons.push('CASH_EVENT_AMOUNT_UNVERIFIED');
    if (reasons.length) issues.push(...reasons);
    else if (amount !== null) total += amount;
    events.push({
      ...first,
      occurrences: group.length,
      status: reasons.length ? 'UNRESOLVED' : 'INCLUDED',
      issues: reasons,
      observations: group.map((row) => ({ ...row })),
    });
  }
  const resolved = issues.length === 0 && opening !== null && observed !== null;
  const expected = resolved ? opening + total : null;
  const difference = expected !== null && observed !== null ? observed - expected : null;
  return {
    currency: evidence.currency,
    status: !resolved
      ? 'UNRESOLVED'
      : !evidence.declaredComplete
        ? 'UNVERIFIED'
        : difference === 0n
          ? 'MATCH_DECLARED'
          : 'DIFFERENCE_DECLARED',
    authority: 'USER_DECLARED_EVIDENCE',
    basis: evidence.basis,
    opening: { ...evidence.opening },
    closingAt: balance?.asOf ?? null,
    declaredComplete: evidence.declaredComplete,
    observedCash: observed === null ? null : format(observed),
    netMovements: resolved ? format(total) : null,
    expectedCash: expected === null ? null : format(expected),
    difference: difference === null ? null : format(difference),
    inputCount: evidence.events.length,
    uniqueCount: groups.size,
    duplicateCount: evidence.events.length - groups.size,
    issues: [
      ...new Set([
        ...issues,
        ...(!evidence.declaredComplete ? ['CASH_HISTORY_NOT_DECLARED_COMPLETE'] : []),
      ]),
    ],
    events,
  };
}
