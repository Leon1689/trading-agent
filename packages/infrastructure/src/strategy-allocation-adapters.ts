import { AllocationOriginSchema } from '../../contracts/src/allocation-funding.ts';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { createStrategyAllocation } from '../../application/src/strategy-allocation.ts';
import {
  AllocationPlanSchema,
  AllocationReportSchema,
} from '../../contracts/src/strategy-allocation.ts';
import { StrategyVersionSchema } from '../../contracts/src/trading-library.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type {
  AllocationDependencies,
  AllocationPlan,
  AllocationReport,
} from '../../domain/src/strategy-allocation.ts';
import type { StrategyControlStore } from './strategy-control-adapters.ts';

const body = (value: unknown): Record<string, unknown> => {
  const parsed = z.record(z.string(), z.unknown()).parse(value);
  const copy = { ...parsed };
  delete copy.updatedAt;
  return copy;
};
function reportBody(value: unknown): AllocationReport {
  const copy = body(value);
  delete copy.revision;
  return AllocationReportSchema.parse(copy);
}
export function createStrategyAllocationAdapter(
  input: Omit<AllocationDependencies, 'repository' | 'createId'> & { store: StrategyControlStore },
): ReturnType<typeof createStrategyAllocation> {
  const store = input.store;
  const plan = (value: unknown): AllocationPlan => AllocationPlanSchema.parse(body(value));
  return createStrategyAllocation({
    ...input,
    createId: randomUUID,
    repository: {
      transaction: (work) => store.transaction(work),
      list() {
        const rows = z
          .array(z.object({ id: z.string() }))
          .parse(
            store.db
              .prepare('SELECT id FROM records WHERE kind=? ORDER BY id LIMIT 201')
              .all('strategyAllocation'),
          );
        if (rows.length > 200)
          throw new TradingError('ALLOCATION_CAPACITY', '计划数量超限，不能截断后分配资金。');
        return rows.map((row) => plan(store.get('strategyAllocation', row.id)));
      },
      get(id) {
        const value = store.get('strategyAllocation', id);
        return value == null ? null : plan(value);
      },
      save: (value, revision) =>
        plan(
          store.put(
            'strategyAllocation',
            value.id,
            AllocationPlanSchema.parse({ ...value, revision: revision + 1 }),
            revision,
          ),
        ),
      version(id) {
        const value = store.get('taskStrategyVersion', id);
        return value == null ? null : StrategyVersionSchema.parse(value);
      },
      archived: (id) => store.get('taskStrategyArchive', id) != null,
      saveReport: (report) => {
        store.put('strategyAllocationReport', report.id, AllocationReportSchema.parse(report), 0);
      },
      report(id) {
        const value = store.get('strategyAllocationReport', id);
        return value == null ? null : reportBody(value);
      },
      draft(snapshotKey, symbol, adjustment) {
        const key = createHash('sha256')
          .update(JSON.stringify([snapshotKey, symbol]))
          .digest('hex');
        const value = store.get('strategyAllocationDraft', key);
        if (value == null) return null;
        const saved = z.object({ draftId: z.string(), digest: z.string().optional() }).parse(value);
        if (
          (!saved.digest && adjustment.assetClass) ||
          (saved.digest &&
            saved.digest !== createHash('sha256').update(JSON.stringify(adjustment)).digest('hex'))
        )
          throw new TradingError(
            'ALLOCATION_DRAFT_CONFLICT',
            '同一时点的草稿参数不同，须核实原草稿并提供更新的快照。',
            409,
          );
        return saved.draftId;
      },
      saveDraft(snapshotKey, symbol, draftId, adjustment, source) {
        const terms = createHash('sha256').update(JSON.stringify(adjustment)).digest('hex');
        store.put(
          'strategyAllocationOrigin',
          draftId,
          AllocationOriginSchema.parse({ ...source, snapshotKey, symbol, terms }),
          0,
        );
        const key = createHash('sha256')
          .update(JSON.stringify([snapshotKey, symbol]))
          .digest('hex');
        store.put(
          'strategyAllocationDraft',
          key,
          {
            snapshotKey,
            symbol,
            draftId,
            digest: terms,
            fundingReview: true,
          },
          0,
        );
      },
      audit(operation, planId, reportId, run) {
        store.append({
          operation,
          planId,
          ...(run ? { ...run, diagnostics: RunDiagnosticsSchema.parse(run.diagnostics) } : {}),
          ...(reportId ? { reportId } : {}),
          orderSubmitted: false,
        });
      },
      notify(report) {
        store.put(
          'notification',
          report.id,
          {
            type: 'STRATEGY_ALLOCATION',
            ...(report.diagnostics ? { diagnostics: report.diagnostics } : {}),
            title:
              report.status === 'REVIEW_REQUIRED' ? '跨策略资金清单待核对' : '跨策略资金检查未通过',
            message: `${report.configuration.name} · ${report.accountId} · ${report.reason ?? '仅研究差额，订单仍需逐笔人工确认。'}`,
            reportId: report.id,
            planId: report.planId,
            createdAt: report.createdAt,
            requiredScopes: report.requiredScopes,
            read: false,
            status: 'UNREAD',
            source: 'USER_CONFIRMED_SNAPSHOT',
            liveMarketData: false,
          },
          0,
        );
      },
    },
  });
}
