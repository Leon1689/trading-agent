import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import { createRunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import {
  AllocationConfigurationSchema,
  AllocationDraftInputSchema,
  AllocationMutationSchema,
  AllocationSaveSchema,
  AllocationSnapshotInputSchema,
} from '../../contracts/src/strategy-allocation.ts';
import { calculateAllocation } from '../../domain/src/strategy-allocation.ts';
import type {
  AllocationContext,
  AllocationDependencies,
  AllocationPlan,
  AllocationReport,
} from '../../domain/src/strategy-allocation.ts';
import {
  latestAllocationOccurrence,
  nextAllocationOccurrence,
} from '../../domain/src/daily-schedule.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

function check(value: unknown, code: string, message: string, status = 409): asserts value {
  if (!value) throw new TradingError(code, message, status);
}
/** Account-wide research plans. There is intentionally no broker, approval, or submit port. */
export function createStrategyAllocation(dependencies: AllocationDependencies): StrategyAllocation {
  const repo = dependencies.repository;
  const time = (): string => new Date(dependencies.now()).toISOString();
  function access(context: AllocationContext, scopes: readonly string[], human = false): void {
    DiagnosticIdSchema.optional().parse(context.traceId);
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    check(
      ['portfolio', ...scopes].every((scope) => context.allowedScopes.includes(scope)),
      'SCOPE_DENIED',
      '请明确授权访问计划所依赖的私人策略资料。',
      403,
    );
    if (human)
      check(
        context.authority === 'HUMAN_UI',
        'HUMAN_REQUIRED',
        '计划变更和草稿转交只能由本人在界面操作。',
        403,
      );
  }
  function get(id: string, revision: number, context: AllocationContext): AllocationPlan {
    const plan = repo.get(id);
    check(plan, 'ALLOCATION_NOT_FOUND', '资金计划不存在。', 404);
    access(context, plan.requiredScopes, true);
    check(plan.revision === revision, 'VERSION_CONFLICT', '计划已变化，请刷新后重新核对。');
    return plan;
  }
  function account(plan: { accountId: string }): void {
    check(
      dependencies.allowedAccount(plan.accountId),
      'PAPER_ACCOUNT_DENIED',
      '仅允许当前部署白名单中的 IBKR Paper 账户。',
      403,
    );
  }
  function versions(
    plan: { sleeves: AllocationPlan['sleeves'] },
    context: AllocationContext,
  ): string[] {
    const required = new Set(['portfolio']);
    const strategyIds = new Set<string>();
    for (const sleeve of plan.sleeves) {
      const version = repo.version(sleeve.strategyVersionId);
      check(
        version && version.id === sleeve.strategyVersionId,
        'STRATEGY_VERSION_REQUIRED',
        '策略版本不存在。',
      );
      access(context, version.requiredScopes);
      check(
        version.status === 'READY' &&
          !repo.archived(version.strategyId) &&
          Object.keys(version.fields).every(
            (k) =>
              ['compiledRule', 'researchOrigin', 'name', 'objective'].includes(k) ||
              version.parameterSources[k] === 'USER',
          ),
        'STRATEGY_NOT_READY',
        '策略尚未完整接受或已归档。',
      );
      check(
        version.fields.currency === 'USD',
        'STRATEGY_CURRENCY',
        '当前仅支持明确为 USD 的策略。',
      );
      check(
        !strategyIds.has(version.strategyId),
        'DUPLICATE_STRATEGY',
        '同一策略不能通过多个版本重复分配资金。',
      );
      strategyIds.add(version.strategyId);
      version.requiredScopes.forEach((scope) => required.add(scope));
    }
    return [...required];
  }
  function fresh(plan: AllocationPlan): void {
    check(plan.snapshot, 'ALLOCATION_SNAPSHOT_REQUIRED', '尚未提供完整、明确的账户快照。');
    check(
      plan.snapshot.accountId === plan.accountId,
      'ALLOCATION_ACCOUNT_MISMATCH',
      '快照账户与计划不一致。',
    );
    const age = dependencies.now() - Date.parse(plan.snapshot.asOf);
    check(
      age >= 0 && age <= plan.maxSnapshotAgeSeconds * 1000,
      'ALLOCATION_STALE_SNAPSHOT',
      '快照过期或来自未来，需要重新核对数据。',
    );
  }
  function evaluate(
    plan: AllocationPlan,
    context: AllocationContext,
    occurrenceAt: string | null,
    diagnostics: RunDiagnostics,
  ): AllocationReport {
    access(context, plan.requiredScopes);
    check(plan.state === 'ACTIVE', 'ALLOCATION_PAUSED', '计划已暂停。');
    const configuration = AllocationConfigurationSchema.parse(
      Object.fromEntries(
        Object.keys(AllocationConfigurationSchema.shape).map((key) => [
          key,
          plan[key as keyof AllocationPlan],
        ]),
      ),
    );
    let calculation: AllocationReport['calculation'] = null;
    let status: AllocationReport['status'] = 'REVIEW_REQUIRED';
    let reason: string | null = null;
    try {
      account(plan);
      versions(plan, context);
      fresh(plan);
      calculation = calculateAllocation(plan, plan.snapshot!, time());
    } catch (error) {
      if (!(error instanceof TradingError)) throw error;
      reason = error.code;
      status = reason === 'ALLOCATION_PAUSE_LINE' ? 'PAUSED' : 'BLOCKED';
    }
    const report: AllocationReport = {
      id: dependencies.createId(),
      diagnostics,
      planId: plan.id,
      planRevision: plan.revision,
      accountId: plan.accountId,
      createdAt: time(),
      occurrenceAt,
      status,
      reason,
      configuration,
      snapshot: plan.snapshot,
      calculation,
      requiredScopes: plan.requiredScopes,
      orderSubmitted: false,
    };
    access(context, plan.requiredScopes);
    repo.saveReport(report);
    repo.save(
      {
        ...plan,
        lastReportId: report.id,
        diagnostics,
        state: status === 'PAUSED' ? 'PAUSED' : plan.state,
        pauseReason: status === 'PAUSED' ? reason : plan.pauseReason,
        nextRunAt:
          status === 'PAUSED'
            ? null
            : occurrenceAt && plan.schedule
              ? new Date(nextAllocationOccurrence(plan.schedule, dependencies.now())).toISOString()
              : plan.nextRunAt,
      },
      plan.revision,
    );
    repo.notify(report);
    repo.audit('allocation.evaluate', plan.id, report.id, { diagnostics, status: 'OK' });
    return report;
  }
  function runEvaluation(
    select: () => AllocationPlan | null,
    context: AllocationContext,
    manual: boolean,
  ): AllocationReport | null {
    let diagnostics: RunDiagnostics | undefined;
    let planId: string | undefined;
    try {
      return repo.transaction(() => {
        const plan = select();
        if (!plan) return null;
        access(context, plan.requiredScopes);
        planId = plan.id;
        diagnostics = RunDiagnosticsSchema.parse(
          createRunDiagnostics({
            taskId: dependencies.createId(),
            traceId: context.traceId,
            now: dependencies.now(),
            manual,
            accountId: plan.accountId,
          }),
        );
        repo.audit('allocation.run', plan.id, undefined, { diagnostics, status: 'STARTED' });
        const occurrence =
          !manual && plan.schedule
            ? new Date(latestAllocationOccurrence(plan.schedule, dependencies.now())).toISOString()
            : null;
        return evaluate(plan, context, occurrence, diagnostics);
      });
    } catch (error) {
      if (diagnostics && planId) {
        repo.audit('allocation.run', planId, undefined, {
          diagnostics,
          status: context.signal?.aborted ? 'ABORTED' : 'FAILED',
          code: context.signal?.aborted ? 'ALLOCATION_ABORTED' : 'ALLOCATION_RUN_FAILED',
        });
      }
      throw error;
    }
  }
  return {
    list(context: AllocationContext) {
      access(context, []);
      const plans = repo
        .list()
        .filter((plan) =>
          plan.requiredScopes.every((scope) => context.allowedScopes.includes(scope)),
        );
      return {
        plans,
        reports: plans.flatMap((plan) =>
          plan.lastReportId ? (repo.report(plan.lastReportId) ?? []) : [],
        ),
        schedulingEnabled: dependencies.schedulingEnabled(),
      };
    },
    human: {
      save(raw: unknown, context: AllocationContext): AllocationPlan {
        access(context, [], true);
        const input = AllocationSaveSchema.parse(raw);
        return repo.transaction(() => {
          const old = input.id ? get(input.id, input.expectedRevision, context) : null;
          check(old || input.expectedRevision === 0, 'VERSION_CONFLICT', '新计划的版本应为零。');
          check(
            !old || old.accountId === input.configuration.accountId,
            'ALLOCATION_ACCOUNT_IMMUTABLE',
            '计划账户不可变更，请使用独立计划。',
          );
          account(input.configuration);
          const requiredScopes = versions(input.configuration, context);
          const others = repo.list().filter((plan) => plan.id !== old?.id);
          check(others.length < 200, 'ALLOCATION_CAPACITY', '资金计划数量已达上限。');
          check(
            !others.some((plan) => plan.accountId === input.configuration.accountId),
            'ALLOCATION_ACCOUNT_EXISTS',
            '每个账户只保留一个统一资金计划，避免重复分配。',
          );
          const saved = repo.save(
            {
              ...input.configuration,
              id: old?.id ?? dependencies.createId(),
              createdAt: old?.createdAt ?? time(),
              requiredScopes,
              snapshot: null,
              state: 'PAUSED',
              pauseReason: 'CONFIGURATION_REQUIRES_REVIEW',
              nextRunAt: null,
              lastReportId: null,
            },
            old?.revision ?? 0,
          );
          repo.audit('allocation.save', saved.id);
          return saved;
        });
      },
      snapshot(raw: unknown, context: AllocationContext): AllocationPlan {
        const input = AllocationSnapshotInputSchema.parse(raw);
        return repo.transaction(() => {
          const plan = get(input.id, input.expectedRevision, context);
          account(plan);
          check(
            input.snapshot.accountId === plan.accountId,
            'ALLOCATION_ACCOUNT_MISMATCH',
            '快照账户与计划不一致。',
          );
          const candidate = { ...plan, snapshot: input.snapshot };
          fresh(candidate);
          check(
            !plan.snapshot || Date.parse(input.snapshot.asOf) >= Date.parse(plan.snapshot.asOf),
            'ALLOCATION_OLDER_SNAPSHOT',
            '不能用更早的数据覆盖较新的快照。',
          );
          const saved = repo.save({ ...candidate, lastReportId: null }, plan.revision);
          repo.audit('allocation.snapshot', plan.id);
          return saved;
        });
      },
      pause(raw: unknown, context: AllocationContext): AllocationPlan {
        const input = AllocationMutationSchema.parse(raw);
        return repo.transaction(() => {
          const plan = get(input.id, input.expectedRevision, context);
          const saved = repo.save(
            {
              ...plan,
              state: 'PAUSED',
              pauseReason: 'HUMAN_REQUEST',
              nextRunAt: null,
              lastReportId: null,
            },
            plan.revision,
          );
          repo.audit('allocation.pause', plan.id);
          return saved;
        });
      },
      resume(raw: unknown, context: AllocationContext): AllocationPlan {
        const input = AllocationMutationSchema.parse(raw);
        return repo.transaction(() => {
          const plan = get(input.id, input.expectedRevision, context);
          account(plan);
          versions(plan, context);
          fresh(plan);
          check(plan.state === 'PAUSED', 'ALLOCATION_ALREADY_ACTIVE', '计划已启用。');
          calculateAllocation(plan, plan.snapshot!, time());
          const saved = repo.save(
            {
              ...plan,
              state: 'ACTIVE',
              pauseReason: null,
              lastReportId: null,
              nextRunAt: plan.schedule
                ? new Date(
                    nextAllocationOccurrence(plan.schedule, dependencies.now()),
                  ).toISOString()
                : null,
            },
            plan.revision,
          );
          repo.audit('allocation.resume', plan.id);
          return saved;
        });
      },
      run(raw: unknown, context: AllocationContext): AllocationReport {
        const input = AllocationMutationSchema.parse(raw);
        const report = runEvaluation(
          () => get(input.id, input.expectedRevision, context),
          context,
          true,
        );
        check(report, 'ALLOCATION_NOT_FOUND', '资金计划不存在。', 404);
        return report;
      },
      draft(raw: unknown, context: AllocationContext) {
        const input = AllocationDraftInputSchema.parse(raw);
        return repo.transaction(() => {
          const plan = get(input.id, input.expectedRevision, context);
          account(plan);
          versions(plan, context);
          fresh(plan);
          access(context, ['trade'], true);
          check(
            plan.state === 'ACTIVE' && plan.lastReportId === input.reportId,
            'ALLOCATION_REPORT_SUPERSEDED',
            '仅当前未暂停计划的最新核对清单可转交草稿。',
          );
          const report = repo.report(input.reportId);
          check(
            report &&
              report.planId === plan.id &&
              report.planRevision + 1 === plan.revision &&
              report.status === 'REVIEW_REQUIRED',
            'ALLOCATION_REPORT_SUPERSEDED',
            '核对清单版本已变化。',
          );
          const adjustment = report.calculation?.adjustments.find(
            (row) => row.symbol === input.symbol,
          );
          check(adjustment, 'ALLOCATION_LINE_NOT_FOUND', '该标的没有可转交的调整项。');
          const current = calculateAllocation(plan, plan.snapshot!, time()).adjustments.find(
            (row) => row.symbol === input.symbol,
          );
          check(
            current &&
              report.accountId === plan.accountId &&
              current.side === adjustment.side &&
              current.quantity === adjustment.quantity &&
              current.priceMinor === adjustment.priceMinor &&
              current.assetClass === adjustment.assetClass &&
              JSON.stringify(current.option) === JSON.stringify(adjustment.option) &&
              current.feeMinor === adjustment.feeMinor &&
              current.notionalMinor === adjustment.notionalMinor,
            'ALLOCATION_REPORT_SUPERSEDED',
            '清单与重新核算的条件不同，请重新生成。',
          );
          const snapshotKey = JSON.stringify([
            plan.accountId,
            new Date(plan.snapshot!.asOf).toISOString(),
          ]);
          const existing = repo.draft(snapshotKey, input.symbol, current);
          if (existing)
            return { draftId: existing, reportId: report.id, orderSubmitted: false as const };
          const diagnostics = RunDiagnosticsSchema.parse(
            createRunDiagnostics({
              taskId: dependencies.createId(),
              traceId: context.traceId,
              now: dependencies.now(),
              manual: true,
              accountId: plan.accountId,
            }),
          );
          const draft = dependencies.createDraft(
            {
              accountId: plan.accountId,
              reportId: report.id,
              adjustment: current,
            },
            { traceId: diagnostics.traceId, taskId: diagnostics.taskId },
          );
          repo.saveDraft(snapshotKey, input.symbol, draft.id, current, {
            planId: plan.id,
            sourceReportId: report.id,
            accountId: plan.accountId,
          });
          repo.audit('allocation.draft', plan.id, report.id, { diagnostics, status: 'DRAFTED' });
          return { draftId: draft.id, reportId: report.id, orderSubmitted: false as const };
        });
      },
    },
    system: {
      tick(context: AllocationContext): AllocationReport[] {
        if (!dependencies.schedulingEnabled()) return [];
        access(context, []);
        const results: AllocationReport[] = [];
        // Synchronous calculation and all persistence share one SQLite transaction. There is no
        // external I/O to lease; a second process observes the advanced due time after commit.
        for (const candidate of repo.list()) {
          context.signal?.throwIfAborted();
          context.assertCurrent?.();
          if (!candidate.requiredScopes.every((scope) => context.allowedScopes.includes(scope)))
            continue;
          const result = runEvaluation(
            () => {
              const plan = repo.get(candidate.id);
              if (
                !plan ||
                plan.state !== 'ACTIVE' ||
                !plan.schedule ||
                !plan.nextRunAt ||
                Date.parse(plan.nextRunAt) > dependencies.now()
              )
                return null;
              return plan;
            },
            context,
            false,
          );
          if (result) results.push(result);
        }
        return results;
      },
    },
  };
}

export type StrategyAllocation = {
  list(context: AllocationContext): {
    plans: AllocationPlan[];
    reports: AllocationReport[];
    schedulingEnabled: boolean;
  };
  human: {
    save(raw: unknown, context: AllocationContext): AllocationPlan;
    snapshot(raw: unknown, context: AllocationContext): AllocationPlan;
    pause(raw: unknown, context: AllocationContext): AllocationPlan;
    resume(raw: unknown, context: AllocationContext): AllocationPlan;
    run(raw: unknown, context: AllocationContext): AllocationReport;
    draft(
      raw: unknown,
      context: AllocationContext,
    ): { draftId: string; reportId: string; orderSubmitted: false };
  };
  system: { tick(context: AllocationContext): AllocationReport[] };
};
