import { DailyAttributionSchema } from '../../contracts/src/daily-attribution.ts';
import type { DailyContribution } from '../../contracts/src/daily-attribution.ts';
import { HoldingsContributionInputSchema } from '../../contracts/src/holdings-contribution.ts';
import type { HoldingsContributionInput } from '../../contracts/src/holdings-contribution.ts';
import { DailySnapshotSchema } from '../../contracts/src/task-runtime.ts';
import { reconcileDailyEvidence } from '../../domain/src/daily-attribution.ts';
import { isDocument } from './tasks/common.ts';

const unavailable = (
  issue: NonNullable<Exclude<DailyContribution, { status: 'RECONCILED' }>['issue']>,
): DailyContribution => ({
  status: 'UNAVAILABLE',
  issue,
  reason:
    issue === 'NOT_PROVIDED'
      ? '固定快照未提供可核对的逐持仓日收益及统计区间，不能由市值、成本或现金差推算收益贡献。'
      : '日损益依据或现金核对不完整，请复核来源和统计期间。未将缺项当成零。',
});

/** Reusable for creation and immutable readback. Human input always retains its own provenance. */
export function dailyAttribution(
  raw: unknown,
  now: number,
  manual?: HoldingsContributionInput,
): DailyContribution {
  const parsed = DailySnapshotSchema.safeParse(raw);
  if (!parsed.success || !Number.isFinite(now)) return unavailable('COVERAGE');
  const snapshot = parsed.data;
  const source = snapshot.data.dailyPnl;
  if (!manual && source === undefined) return unavailable('NOT_PROVIDED');
  if (!manual && (!isDocument(source) || source.snapshotId !== undefined))
    return unavailable('EVIDENCE');
  const result = HoldingsContributionInputSchema.safeParse(
    manual ?? { ...(isDocument(source) ? source : {}), snapshotId: snapshot.id },
  );
  if (!result.success || !result.data.dailyDetails) return unavailable('EVIDENCE');
  const { dailyDetails, ...evidence } = result.data;
  const computed = reconcileDailyEvidence(snapshot, { ...evidence, dailyDetails }, now, !!manual);
  if ('issue' in computed) return unavailable(computed.issue);
  const value = DailyAttributionSchema.safeParse({
    status: 'RECONCILED',
    sourceKind: manual
      ? 'HUMAN_IMPORTED_UNVERIFIED'
      : snapshot.mode === 'synthetic'
        ? 'SYNTHETIC_FIXTURE'
        : 'BROKER_REPORTED',
    accountId: evidence.accountId,
    snapshotId: snapshot.id,
    snapshotRevision: snapshot.revision ?? 1,
    sourceId: evidence.sourceId,
    sourceDescription: evidence.sourceDescription,
    periodStartAt: evidence.periodStartAt,
    periodEndAt: evidence.periodEndAt,
    timeZone: evidence.timeZone,
    sourceObservedAt: evidence.sourceObservedAt,
    priceSource: dailyDetails.priceSource,
    activitySource: dailyDetails.activitySource,
    evaluatedAt: new Date(now).toISOString(),
    rows: computed.rows,
    totals: computed.totals,
    tradingAuthority: false,
  });
  return value.success ? value.data : unavailable('EVIDENCE');
}
