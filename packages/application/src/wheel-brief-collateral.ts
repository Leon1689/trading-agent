import { WheelCollateralObservationSchema } from '../../contracts/src/wheel-collateral.ts';
import { validateWheelInput } from '../../contracts/src/wheel-analysis.ts';
import { collateralFacts, checkCollateral } from '../../domain/src/wheel-collateral.ts';
import type { CollateralFacts, CollateralIssue } from '../../domain/src/wheel-collateral.ts';
import type { TaskAccountSnapshot, TaskDocument } from '../../domain/src/trading-task-ports.ts';
import type { WheelBriefReport } from '../../domain/src/wheel-brief.ts';

import type { WheelBrief } from '../../contracts/src/wheel-brief.ts';
function observation(
  snapshot: TaskAccountSnapshot,
): ReturnType<typeof WheelCollateralObservationSchema.parse> | null {
  const read = WheelCollateralObservationSchema.safeParse(snapshot);
  if (!read.success) return null;
  return read.data;
}
function extract(
  snapshot: ReturnType<typeof observation>,
  symbol: string,
  currency: string,
  strategy: 'CC' | 'CSP',
  now: number,
): CollateralFacts | CollateralIssue {
  if (!snapshot) return 'INCOMPLETE';
  return collateralFacts(
    snapshot,
    { accountId: snapshot.accountId, symbol, currency, strategy, now },
    [],
    { items: [], recheckAfter: null, unresolved: false },
  );
}

/** The holdings projection never consumes local orders or grants execution permission. */
export function addBriefCollateral(
  brief: WheelBriefReport,
  snapshot: TaskAccountSnapshot,
  now: number,
): WheelBrief {
  const source = observation(snapshot);
  const puts = new Map<string, CollateralFacts | CollateralIssue>();
  const holdings = brief.holdings.map((row) => {
    const { symbol, currency } = row;
    const shares = extract(source, symbol, currency, 'CC', now);
    const cash = puts.get(currency) ?? extract(source, symbol, currency, 'CSP', now);
    puts.set(currency, cash);
    const cc = typeof shares === 'string' ? null : shares;
    const csp = typeof cash === 'string' ? null : cash;
    // Keep the older position-only calculation explicitly scoped when no order list was recorded.
    // Once orders are present they must agree with the reservation and delivery evidence.
    const hasOrders = snapshot.data.orders !== undefined;
    return {
      ...row,
      ...(hasOrders
        ? {
            availableShares: row.availableShares === null ? null : (cc?.availableShares ?? null),
            coveredShares: cc?.coveredShares ?? null,
          }
        : {}),
      collateral: {
        sharesIssue:
          typeof shares === 'string' ? shares : row.availableShares === null ? 'SHARES' : null,
        cashIssue: typeof cash === 'string' ? cash : null,
        grossForPuts: csp?.grossForPuts ?? null,
        settledAvailable: csp?.settledAvailable ?? null,
        putDemand: csp?.putDemand ?? null,
      },
    };
  });
  return { ...brief, holdings };
}
export function accountEvidenceIssue(
  snapshot: TaskAccountSnapshot,
  symbol: string,
  strategy: 'CC' | 'CSP',
  evidence: TaskDocument,
  now: number,
): CollateralIssue | null {
  const checked = validateWheelInput({ ...evidence, symbol, strategy });
  if (!checked.success) return 'INCOMPLETE';
  const facts = extract(observation(snapshot), symbol, checked.data.currency, strategy, now);
  return typeof facts === 'string' ? facts : checkCollateral(facts, checked.data, []);
}
