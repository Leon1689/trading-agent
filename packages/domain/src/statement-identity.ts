import type { CashMovement } from './cash-reconciliation.ts';
import { parseReconciliationDecimal, formatReconciliationDecimal } from './reconciliation.ts';
import type { StatementIdentity, StatementObservation } from './reconciliation-records.ts';

export function statementKey(i: StatementIdentity): string[] {
  return [
    i.kind,
    i.authority,
    i.provider,
    i.environment,
    i.namespace,
    i.source,
    i.sourceMode,
    i.inputAuthority,
    i.accountId,
    i.currency,
    i.eventId,
  ];
}
/** Stable identity is independent of amount formatting, timezone spelling and display order. */
export function statementFacts(m: CashMovement): (number | string)[] {
  const amount = parseReconciliationDecimal(m.netAmount);
  const at = Date.parse(m.at);
  return [
    m.accountId,
    m.currency,
    m.eventId,
    m.kind,
    Number.isFinite(at) ? at : m.at,
    amount === null ? m.netAmount : formatReconciliationDecimal(amount),
    m.sourceRef,
  ];
}
export function validStatementObservation(
  value: StatementObservation,
  hash: (value: unknown) => string,
): boolean {
  const i = value.identity;
  const found = new Set<string>();
  if (hash(statementKey(i)) !== value.key || value.variants.length !== value.revision) return false;
  for (const { facts, fingerprint } of value.variants) {
    if (
      found.has(fingerprint) ||
      facts.eventId !== i.eventId ||
      facts.accountId !== i.accountId ||
      facts.currency !== i.currency ||
      hash(statementFacts(facts)) !== fingerprint
    )
      return false;
    found.add(fingerprint);
  }
  return true;
}
