import type { RiskInput, RiskIssue, RiskOptionEvidence } from './account-risk-types.ts';
import type { ObservedDelta } from './wheel-delta.ts';
import { direction, unit } from './wheel-delta.ts';
import { SCALE, fixed, expiry, positiveInteger } from './wheel-brief-values.ts';
import { exact } from './asset-valuation.ts';
import { sourceTime } from './value-account.ts';
import type { TaskDocument } from './trading-task-ports.ts';

type OptionValuation = { issue: RiskIssue } | { amount: bigint; option: RiskOptionEvidence };
export function deltaValue(
  row: TaskDocument,
  quote: RiskInput['options'][number],
  observation: ObservedDelta | undefined,
  rate: bigint,
  asOf: string,
  statement: boolean,
): OptionValuation {
  if (sourceTime(quote.asOf) !== sourceTime(asOf)) return { issue: 'OPTION_TIME' };
  const right = direction(row.right);
  const expiration = expiry(row.expiration ?? row.expiry);
  const multiplier = positiveInteger(row.multiplier);
  const quantity = fixed(row.quantity);
  const price = fixed(quote.price);
  if (
    !right ||
    !expiration ||
    expiration < asOf.slice(0, 10) ||
    !multiplier ||
    !quantity ||
    quantity % SCALE !== 0n ||
    !price ||
    price < 0n ||
    row.currency !== quote.currency ||
    row.underlyingSymbol !== quote.underlyingSymbol ||
    fixed(row.deliverableShares) !== multiplier ||
    (!statement &&
      (row.standardDeliverableVerified !== true || row.settlementType !== 'PHYSICAL')) ||
    (statement && row.adjusted !== false)
  )
    return { issue: 'OPTION_CONTRACT' };
  // Declared deltas are always hypothetical. A missing observation cannot be inferred from premium.
  const scenario = quote.unitDelta !== undefined;
  if (
    !scenario &&
    (!observation ||
      observation.instrumentId !== row.instrumentId ||
      observation.unit !== 'PER_UNDERLYING_UNIT' ||
      sourceTime(observation.asOf) !== sourceTime(asOf))
  )
    return { issue: 'OPTION_DELTA' };
  const delta = unit(scenario ? quote.unitDelta : observation?.value, right);
  if (delta === null) return { issue: 'OPTION_DELTA' };
  const shares = (quantity / SCALE) * (multiplier / SCALE);
  return {
    amount: shares * delta * price * rate,
    option: {
      basis: scenario ? 'SCENARIO' : 'SNAPSHOT',
      right,
      contracts: (quantity / SCALE).toString(),
      multiplier: (multiplier / SCALE).toString(),
      unitDelta: exact(delta, 8),
      deltaSource: scenario ? quote.source : observation!.source,
      deltaAsOf: scenario ? quote.asOf : observation!.asOf,
      price: quote.price,
      currency: quote.currency,
      fxRate: exact(rate, 12),
    },
  };
}
