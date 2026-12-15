import { isIbkrPaperAccountId } from '../../contracts/src/account-id.ts';
import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import { createRunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { StrategyArchive } from '../../domain/src/strategy-controls.ts';
import {
  StrategyArchiveInputSchema,
  StrategyMonitorIdSchema,
  StrategyMonitorMutationSchema,
  StrategyMonitorSnapshotSchema,
  StrategyMonitorStartSchema,
  StrategySnapshotInputSchema,
} from '../../contracts/src/strategy-controls.ts';
import {
  CompiledRuleSchema,
  RuleBacktestDataSchema,
  RulePlanDraftSchema,
} from '../../contracts/src/strategy-rules.ts';
import { compileStrategyRule } from '../../domain/src/strategy-rules.ts';
import { backtestRules } from '../../domain/src/rule-backtest.ts';
import type { RuleBacktestData } from '../../domain/src/strategy-rules.ts';
import type {
  StrategyControlContext,
  StrategyControlsDependencies,
  StrategyDataSource,
  StrategyMonitor,
} from '../../domain/src/strategy-controls.ts';

export class StrategyControlError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'StrategyControlError';
    this.code = code;
    this.status = status;
  }
}
const active = (row: StrategyMonitor): boolean => !['PAUSED', 'ENDED'].includes(row.status);
const allowed = (required: readonly string[], context: StrategyControlContext): boolean =>
  required.every((scope) => context.allowedScopes.includes(scope));
function check(value: unknown, code: string, message: string, status = 400): asserts value {
  if (!value) throw new StrategyControlError(code, message, status);
}
function checkpoint(context: StrategyControlContext): void {
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
}
function codeOf(error: unknown): string {
  return error instanceof Error &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z_]{1,80}$/.test(error.code)
    ? error.code
    : 'STRATEGY_MONITOR_DATA_ERROR';
}

/** Human lifecycle commands and an internal read/evaluate/draft worker have different capabilities. */
export function createStrategyControls(
  dependencies: StrategyControlsDependencies,
): StrategyControls {
  const repo = dependencies.repository;
  check(
    Number.isSafeInteger(dependencies.maxActiveMonitors) && dependencies.maxActiveMonitors >= 1,
    'INVALID_MONITOR_LIMIT',
    '监控并行上限无效。',
  );
  check(
    Number.isSafeInteger(dependencies.leaseMs) && dependencies.leaseMs >= 1000,
    'INVALID_LEASE',
    '监控租约无效。',
  );
  check(
    Number.isSafeInteger(dependencies.maxPaperSignalAgeMs) && dependencies.maxPaperSignalAgeMs > 0,
    'INVALID_SIGNAL_TTL',
    '模拟拟单信号有效期必须明确。',
  );
  const now = (): string => new Date(dependencies.now()).toISOString();
  function access(
    context: StrategyControlContext,
    scopes: readonly string[] = [],
    human = false,
  ): void {
    checkpoint(context);
    check(
      allowed(['portfolio', ...scopes], context),
      'SCOPE_DENIED',
      '策略资料需要独立授权。',
      403,
    );
    if (human)
      check(
        context.authority === 'HUMAN_UI',
        'HUMAN_REQUIRED',
        '只有界面中的本人操作才能改变监控或归档状态。',
        403,
      );
  }
  function requireMonitor(id: string, context: StrategyControlContext): StrategyMonitor {
    const row = repo.getMonitor(id);
    check(row, 'MONITOR_NOT_FOUND', '策略监控不存在。', 404);
    access(context, row.requiredScopes);
    return row;
  }
  function version(
    id: string,
    context: StrategyControlContext,
  ): {
    row: NonNullable<ReturnType<StrategyControlsDependencies['repository']['getVersion']>>;
    rule: ReturnType<typeof CompiledRuleSchema.parse>;
    capital: number;
    currency: string;
  } {
    const row = repo.getVersion(id);
    check(row && row.id === id, 'STRATEGY_VERSION_REQUIRED', '需要明确已保存的策略版本。', 404);
    access(context, row.requiredScopes);
    check(
      row.status === 'READY' && row.parameterSources.rulePlan === 'USER',
      'RULE_NOT_READY',
      '策略参数尚未完整接受。',
      409,
    );
    const rule = CompiledRuleSchema.parse(row.fields.compiledRule);
    const compiled = compileStrategyRule(
      RulePlanDraftSchema.parse(row.fields.rulePlan),
      true,
      typeof row.fields.budget === 'number' ? row.fields.budget : undefined,
      typeof row.fields.maxPositionWeight === 'number' ? row.fields.maxPositionWeight : undefined,
    );
    check(
      compiled.rule && dependencies.hash(compiled.rule) === dependencies.hash(rule),
      'RULE_VERSION_MISMATCH',
      '编译规则与保存参数不一致。',
      409,
    );
    check(
      typeof row.fields.budget === 'number' && typeof row.fields.currency === 'string',
      'STRATEGY_CAPITAL_REQUIRED',
      '策略资金和币种必须明确。',
    );
    return { row, rule, capital: row.fields.budget, currency: row.fields.currency };
  }
  function assertSource(source: StrategyDataSource, context: StrategyControlContext): void {
    if (source.kind === 'UPLOADED_SNAPSHOT') {
      const snapshot = repo.getSnapshot(source.snapshotId);
      check(snapshot, 'SNAPSHOT_NOT_FOUND', '请先上传明确的规则数据快照。', 404);
      access(context, snapshot.requiredScopes);
      check(
        dependencies.hash(snapshot.data) === snapshot.hash,
        'SNAPSHOT_INTEGRITY',
        '数据快照校验失败。',
        409,
      );
      check(
        Date.parse(snapshot.asOf) <= dependencies.now(),
        'FUTURE_SNAPSHOT',
        '数据截至时间不能在未来。',
      );
    } else
      check(
        dependencies.readProvider && dependencies.providerConfigured?.(source.providerId),
        'PROVIDER_UNCONFIGURED',
        '此规则历史数据源尚未配置；不能冒充实时行情。',
        503,
      );
  }
  function assertMode(
    input: { mode: StrategyMonitor['mode']; accountId?: string | null },
    context: StrategyControlContext,
  ): void {
    if (input.mode === 'PAPER_DRAFT_ONLY') {
      access(context, ['trade']);
      check(
        input.accountId &&
          isIbkrPaperAccountId(input.accountId) &&
          dependencies.isPaperAccountAllowed(input.accountId) &&
          dependencies.createDraft,
        'PAPER_EXECUTION_DENIED',
        '需要独立DU模拟执行授权。',
        403,
      );
    } else check(!input.accountId, 'LOCAL_ACCOUNT_CONFLICT', '本地研究监控不绑定或冒充券商账户。');
  }
  function capacity(excludeId?: string): void {
    check(
      repo.listMonitors().filter((row) => active(row) && row.id !== excludeId).length <
        dependencies.maxActiveMonitors,
      'MONITOR_QUOTA',
      '已达到配置的并行监控上限。',
      409,
    );
  }
  function mutate(
    raw: unknown,
    context: StrategyControlContext,
    target: 'PAUSED' | 'RUNNING' | 'ENDED',
  ): StrategyMonitor {
    access(context, [], true);
    const input = StrategyMonitorMutationSchema.parse(raw);
    return repo.transaction(() => {
      const row = requireMonitor(input.id, context);
      check(row.revision === input.expectedRevision, 'VERSION_CONFLICT', '监控版本已经变化。', 409);
      check(row.status !== 'ENDED', 'MONITOR_ENDED', '已结束监控不能恢复；请明确新建。', 409);
      if (target === 'RUNNING') {
        check(row.status === 'PAUSED', 'MONITOR_NOT_PAUSED', '只有已暂停监控可以恢复。', 409);
        check(!repo.getArchive(row.strategyId), 'STRATEGY_ARCHIVED', '已归档策略不能运行。', 409);
        assertMode(row, context);
        capacity(row.id);
        assertSource(row.source, context);
      }
      checkpoint(context);
      const saved = repo.saveMonitor(
        {
          ...row,
          status: target,
          runId: null,
          leaseUntil: null,
          nextCheckAt: target === 'RUNNING' ? now() : null,
          endedAt: target === 'ENDED' ? now() : null,
          pausedReason: target === 'PAUSED' ? 'HUMAN_REQUEST' : null,
          lastError: null,
          failures: 0,
          resumeAt: target === 'RUNNING' ? [...row.resumeAt, now()] : row.resumeAt,
        },
        row.revision,
      );
      repo.audit({
        operation: `strategy.monitor.${target.toLowerCase()}`,
        monitorId: row.id,
        strategyVersionId: row.strategyVersionId,
        status: target,
      });
      return saved;
    });
  }
  function prefix(data: RuleBacktestData, date: string, closeAt: string): string {
    return dependencies.hash({
      currency: data.currency,
      calendar: data.calendar,
      timezone: data.timezone,
      priceBasis: data.priceBasis,
      shareMode: data.shareMode,
      sessions: data.sessions.filter((row) => row.date <= date),
      bars: Object.fromEntries(
        Object.entries(data.bars).map(([symbol, rows]) => [
          symbol,
          rows.filter((row) => row.date <= date),
        ]),
      ),
      events: data.events
        .filter((row) => Date.parse(row.availableAt) <= Date.parse(closeAt))
        .sort((left, right) => left.id.localeCompare(right.id)),
    });
  }
  async function evaluate(
    claimed: StrategyMonitor,
    context: StrategyControlContext,
  ): Promise<StrategyMonitor | null> {
    const diagnostics = RunDiagnosticsSchema.parse(claimed.diagnostics);
    check(
      diagnostics.taskId === claimed.runId,
      'MONITOR_RECORD_INVALID',
      '监控运行关联与租约不一致。',
      500,
    );
    const diagnosticEvent = (status: string, code?: string): void => {
      repo.audit({
        operation: 'strategy.monitor.run',
        monitorId: claimed.id,
        strategyVersionId: claimed.strategyVersionId,
        status,
        code,
        diagnostics,
      });
    };
    const fence = (): StrategyMonitor => {
      checkpoint(context);
      const row = repo.getMonitor(claimed.id);
      check(
        row &&
          row.runId === claimed.runId &&
          active(row) &&
          row.revision === claimed.revision &&
          Date.parse(row.leaseUntil ?? '') > dependencies.now(),
        'MONITOR_STALE_LEASE',
        '监控已暂停、修改或租约失效。',
        409,
      );
      return row;
    };
    try {
      fence();
      assertMode(claimed, context);
      const selected = version(claimed.strategyVersionId, context);
      check(!repo.getArchive(selected.row.strategyId), 'STRATEGY_ARCHIVED', '策略已归档。', 409);
      let data: RuleBacktestData;
      if (claimed.source.kind === 'UPLOADED_SNAPSHOT') {
        const snapshot = repo.getSnapshot(claimed.source.snapshotId);
        check(snapshot, 'SNAPSHOT_NOT_FOUND', '数据快照不可用。', 404);
        access(context, snapshot.requiredScopes);
        check(
          dependencies.hash(snapshot.data) === snapshot.hash,
          'SNAPSHOT_INTEGRITY',
          '快照校验失败。',
          409,
        );
        data = snapshot.data;
      } else {
        check(
          dependencies.readProvider && dependencies.providerConfigured?.(claimed.source.providerId),
          'PROVIDER_UNCONFIGURED',
          '规则历史行情源尚未配置。',
          503,
        );
        data = RuleBacktestDataSchema.parse(
          (
            await dependencies.readProvider(
              {
                providerId: claimed.source.providerId,
                strategyVersionId: claimed.strategyVersionId,
              },
              {
                ...context,
                traceId: diagnostics.traceId,
                taskId: diagnostics.taskId,
                allowedScopes: [...context.allowedScopes],
              },
            )
          ).data,
        );
      }
      assertMode(fence(), context);
      check(Date.parse(data.asOf) <= dependencies.now(), 'FUTURE_SNAPSHOT', '数据截至时间在未来。');
      const last = data.sessions.at(-1);
      check(last, 'EMPTY_DATA', '没有已完成的交易session。');
      check(
        Date.parse(last.closeAt) <= dependencies.now(),
        'UNFINISHED_SESSION',
        '未收盘数据不能产生收盘信号。',
      );
      const eligibleAt = Date.parse(last.closeAt) + (claimed.checkDelaySeconds ?? 0) * 1000;
      if (dependencies.now() < eligibleAt) {
        return repo.transaction(() => {
          const row = fence();
          diagnosticEvent('WAITING_DATA');
          return repo.saveMonitor(
            {
              ...row,
              status: 'WAITING_DATA',
              runId: null,
              leaseUntil: null,
              nextCheckAt: new Date(eligibleAt).toISOString(),
              lastError: null,
              failures: 0,
            },
            row.revision,
          );
        });
      }
      if (claimed.lastSessionDate && claimed.lastSessionCloseAt) {
        check(
          last.date >= claimed.lastSessionDate,
          'REGRESSING_DATA',
          '新数据比上次已处理数据更旧。',
          409,
        );
        check(
          prefix(data, claimed.lastSessionDate, claimed.lastSessionCloseAt) ===
            claimed.historyPrefixHash,
          'HISTORY_REVISION',
          '已处理历史已修改，须人工核对并另开研究监控。',
          409,
        );
      }
      if (last.date === claimed.lastSessionDate) {
        return repo.transaction(() => {
          const row = fence();
          diagnosticEvent('WAITING_DATA');
          return repo.saveMonitor(
            {
              ...row,
              status: 'WAITING_DATA',
              runId: null,
              leaseUntil: null,
              nextCheckAt: new Date(dependencies.now() + row.intervalSeconds * 1000).toISOString(),
              lastError: null,
              failures: 0,
            },
            row.revision,
          );
        });
      }
      const result = backtestRules(
        {
          rule: selected.rule,
          data,
          range: { from: claimed.startDate, to: last.date },
          capital: selected.capital,
          currency: selected.currency,
          ...claimed.costs,
          manualResumeAt: claimed.resumeAt,
        },
        fence,
      );
      fence();
      return repo.transaction(() => {
        const row = fence();
        const pending = result.pendingAtEnd;
        let lastSignalKey = row.lastSignalKey;
        let lastDraftId = row.lastDraftId;
        if (
          pending &&
          pending.signalAt === last.closeAt &&
          (!result.paused || pending.action === 'EXIT')
        ) {
          const key = dependencies.hash({
            monitorId: row.id,
            strategyVersionId: row.strategyVersionId,
            signalAt: pending.signalAt,
            action: pending.action,
            eventIds: pending.eventIds,
            reason: pending.reason,
          });
          if (!repo.signalSeen(key)) {
            if (row.mode === 'PAPER_DRAFT_ONLY') {
              check(
                dependencies.now() - Date.parse(pending.signalAt) <=
                  dependencies.maxPaperSignalAgeMs,
                'STALE_PAPER_SIGNAL',
                '信号已超过部署配置的拟单有效期，不能用历史快照生成当前交易草案。',
                409,
              );
              check(
                row.accountId &&
                  dependencies.isPaperAccountAllowed(row.accountId) &&
                  dependencies.createDraft,
                'PAPER_EXECUTION_DENIED',
                '模拟执行授权已失效，不生成草案。',
                403,
              );
              const opening = pending.action === 'ENTER';
              const buy = opening
                ? selected.rule.direction === 'LONG'
                : selected.rule.direction === 'SHORT';
              lastDraftId = dependencies.createDraft(
                {
                  monitorId: row.id,
                  strategyVersionId: row.strategyVersionId,
                  signalKey: key,
                  executionPlan: {
                    signalAt: pending.signalAt,
                    calendar: selected.rule.schedule.calendar,
                    timezone: selected.rule.schedule.timezone,
                    intendedAt: opening ? selected.rule.schedule.executeAt : 'NEXT_SESSION_OPEN',
                    automaticSubmission: false,
                  },
                  accountId: row.accountId,
                  fields: {
                    accountId: row.accountId,
                    symbol: selected.rule.tradeSymbol,
                    assetClass: 'STOCK',
                    side: buy ? 'BUY' : 'SELL',
                    positionEffect: opening ? 'OPEN' : 'CLOSE',
                  },
                },
                { traceId: diagnostics.traceId, taskId: diagnostics.taskId },
              ).id;
            }
            repo.saveSignal({
              id: key,
              monitorId: row.id,
              strategyVersionId: row.strategyVersionId,
              signalAt: pending.signalAt,
              action: pending.action,
              draftId: row.mode === 'PAPER_DRAFT_ONLY' ? lastDraftId : null,
              diagnostics,
            });
            repo.notify({
              id: key,
              monitorId: row.id,
              strategyVersionId: row.strategyVersionId,
              title: '策略研究信号',
              diagnostics,
              message:
                `信号 ${pending.signalAt}；${pending.action === 'ENTER' ? (selected.rule.schedule.executeAt === 'NEXT_SESSION_OPEN' ? '计划下一交易日开盘入场' : '计划下一交易日收盘入场') : '风险退出计划下一交易日开盘'}；未来交易时点须核对新日历，未安排券商定时单。` +
                (row.mode === 'LOCAL_MONITOR'
                  ? '显式数据快照产生研究信号；没有创建或提交交易。'
                  : '已创建缺参订单草案；数量、价格、合约、持仓和最新行情仍须核对，只能由界面逐笔人工确认。'),
              createdAt: now(),
              requiredScopes: row.requiredScopes,
            });
          }
          lastSignalKey = key;
        }
        const saved = repo.saveMonitor(
          {
            ...row,
            status: result.paused ? 'PAUSED' : 'WAITING_DATA',
            pausedReason: result.paused ? 'REPLAY_RISK_LIMIT' : null,
            runId: null,
            leaseUntil: null,
            nextCheckAt: result.paused
              ? null
              : new Date(dependencies.now() + row.intervalSeconds * 1000).toISOString(),
            lastError: null,
            failures: 0,
            lastDataAsOf: data.asOf,
            lastSessionDate: last.date,
            lastSessionCloseAt: last.closeAt,
            historyPrefixHash: prefix(data, last.date, last.closeAt),
            lastSignalKey,
            lastDraftId,
            lastValue: result.metrics.finalValue,
          },
          row.revision,
        );
        repo.audit({
          operation: 'strategy.monitor.evaluated',
          diagnostics,
          monitorId: row.id,
          strategyVersionId: row.strategyVersionId,
          status: saved.status,
        });
        return saved;
      });
    } catch (error) {
      try {
        checkpoint(context);
      } catch {
        diagnosticEvent(
          context.signal?.aborted ? 'ABORTED' : 'DISCARDED',
          context.signal?.aborted ? 'MONITOR_ABORTED' : 'MONITOR_CONTEXT_CHANGED',
        );
        return repo.getMonitor(claimed.id);
      }
      const current = repo.getMonitor(claimed.id);
      if (
        !current ||
        current.runId !== claimed.runId ||
        current.revision !== claimed.revision ||
        !active(current)
      ) {
        diagnosticEvent('DISCARDED', 'MONITOR_SUPERSEDED');
        return current;
      }
      const code = codeOf(error);
      if (context.signal?.aborted || code === 'MONITOR_STALE_LEASE') {
        diagnosticEvent(
          context.signal?.aborted ? 'ABORTED' : 'DISCARDED',
          context.signal?.aborted ? 'MONITOR_ABORTED' : 'MONITOR_STALE_LEASE',
        );
        return current;
      }
      return repo.transaction(() => {
        const row = repo.getMonitor(claimed.id);
        if (
          !row ||
          row.runId !== claimed.runId ||
          row.revision !== claimed.revision ||
          !active(row)
        ) {
          diagnosticEvent('DISCARDED', 'MONITOR_SUPERSEDED');
          return row;
        }
        const revoked = code === 'PAPER_EXECUTION_DENIED';
        const failures = row.failures + 1;
        const retryMs = Math.min(
          3600000,
          row.intervalSeconds * 1000 * 2 ** Math.min(failures - 1, 10),
        );
        const saved = repo.saveMonitor(
          {
            ...row,
            status: revoked ? 'PAUSED' : 'ERROR',
            pausedReason: revoked ? 'PAPER_EXECUTION_DENIED' : row.pausedReason,
            failures,
            lastError: code,
            runId: null,
            leaseUntil: null,
            nextCheckAt: revoked ? null : new Date(dependencies.now() + retryMs).toISOString(),
          },
          row.revision,
        );
        repo.audit({
          operation: 'strategy.monitor.error',
          diagnostics,
          monitorId: row.id,
          strategyVersionId: row.strategyVersionId,
          status: saved.status,
          code,
        });
        if (row.lastError !== code)
          repo.notify({
            id: dependencies.createId(),
            monitorId: row.id,
            strategyVersionId: row.strategyVersionId,
            title: revoked ? '模拟拟单监控已暂停' : '策略监控数据异常',
            diagnostics,
            message: revoked
              ? '模拟账户授权已失效，未生成新草案。请核对权限并人工恢复监控。'
              : '数据未通过校验，监控没有生成订单。请在详情查看错误代码并核对数据截止和来源。',
            createdAt: now(),
            requiredScopes: row.requiredScopes,
          });
        return saved;
      });
    }
  }
  return {
    list(context: StrategyControlContext) {
      access(context);
      return repo.listMonitors().filter((row) => allowed(row.requiredScopes, context));
    },
    get(raw: unknown, context: StrategyControlContext) {
      access(context);
      return requireMonitor(StrategyMonitorIdSchema.parse(raw).id, context);
    },
    human: {
      saveSnapshot(raw: unknown, context: StrategyControlContext) {
        access(context, [], true);
        const input = StrategySnapshotInputSchema.parse(raw);
        check(
          Date.parse(input.data.asOf) <= dependencies.now(),
          'FUTURE_SNAPSHOT',
          '快照时间不能在未来。',
        );
        const requiredScopes = [
          ...new Set([
            'portfolio',
            ...context.allowedScopes.filter((scope) =>
              ['broker', 'ledger', 'files', 'trade'].includes(scope),
            ),
          ]),
        ];
        checkpoint(context);
        const saved = repo.saveSnapshot({
          id: dependencies.createId(),
          name: input.name,
          createdAt: now(),
          asOf: input.data.asOf,
          immutable: true,
          authority: 'USER_SUPPLIED_RULE_DATA',
          data: input.data,
          hash: dependencies.hash(input.data),
          requiredScopes,
        });
        return {
          id: saved.id,
          name: saved.name,
          asOf: saved.asOf,
          immutable: saved.immutable,
          authority: saved.authority,
          liveMarketData: false as const,
        };
      },
      start(raw: unknown, context: StrategyControlContext) {
        access(context, [], true);
        const input = StrategyMonitorStartSchema.parse(raw);
        check(
          input.startDate <= now().slice(0, 10),
          'FUTURE_START',
          '研究监控起始日期不能在未来。',
        );
        return repo.transaction(() => {
          // Serialize eligibility with archive and quota changes from other workers.
          const selected = version(input.strategyVersionId, context);
          check(
            !repo.getArchive(selected.row.strategyId),
            'STRATEGY_ARCHIVED',
            '已归档策略不可启动。',
            409,
          );
          assertSource(input.source, context);
          assertMode(input, context);
          capacity();
          check(
            !repo
              .listMonitors()
              .some((row) => row.strategyId === selected.row.strategyId && row.status !== 'ENDED'),
            'MONITOR_ALREADY_EXISTS',
            '此策略已有未结束监控。',
            409,
          );
          const sourceScopes =
            input.source.kind === 'UPLOADED_SNAPSHOT'
              ? (repo.getSnapshot(input.source.snapshotId)?.requiredScopes ?? [])
              : ['market'];
          const requiredScopes = [
            ...new Set([
              'portfolio',
              ...selected.row.requiredScopes,
              ...sourceScopes,
              ...(input.mode === 'PAPER_DRAFT_ONLY' ? ['trade'] : []),
            ]),
          ];
          access(context, requiredScopes, true);
          const row = repo.saveMonitor(
            {
              id: dependencies.createId(),
              strategyId: selected.row.strategyId,
              strategyVersionId: selected.row.id,
              mode: input.mode,
              accountId: input.accountId ?? null,
              intervalSeconds: input.intervalSeconds,
              ...(input.checkDelaySeconds !== undefined
                ? { checkDelaySeconds: input.checkDelaySeconds }
                : {}),
              startDate: input.startDate,
              costs: input.costs,
              source: input.source,
              status: 'RUNNING',
              requiredScopes,
              createdAt: now(),
              nextCheckAt: now(),
              endedAt: null,
              runId: null,
              leaseUntil: null,
              failures: 0,
              lastError: null,
              lastDataAsOf: null,
              lastSessionDate: null,
              lastSessionCloseAt: null,
              historyPrefixHash: null,
              lastSignalKey: null,
              lastDraftId: null,
              lastValue: null,
              pausedReason: null,
              resumeAt: [],
              liveMarketData: false,
            },
            0,
          );
          repo.audit({
            operation: 'strategy.monitor.started',
            monitorId: row.id,
            strategyVersionId: row.strategyVersionId,
            status: row.status,
          });
          return row;
        });
      },
      pause: (raw: unknown, context: StrategyControlContext) => mutate(raw, context, 'PAUSED'),
      resume: (raw: unknown, context: StrategyControlContext) => mutate(raw, context, 'RUNNING'),
      end: (raw: unknown, context: StrategyControlContext) => mutate(raw, context, 'ENDED'),
      replaceSnapshot(raw: unknown, context: StrategyControlContext) {
        access(context, [], true);
        const input = StrategyMonitorSnapshotSchema.parse(raw);
        const source: StrategyDataSource = {
          kind: 'UPLOADED_SNAPSHOT',
          snapshotId: input.snapshotId,
        };
        assertSource(source, context);
        return repo.transaction(() => {
          const row = requireMonitor(input.id, context);
          check(
            row.revision === input.expectedRevision && row.status !== 'ENDED',
            'VERSION_CONFLICT',
            '监控已改变或结束。',
            409,
          );
          checkpoint(context);
          if (active(row)) assertMode(row, context);
          return repo.saveMonitor(
            {
              ...row,
              source,
              requiredScopes: [
                ...new Set([
                  ...row.requiredScopes,
                  ...(repo.getSnapshot(input.snapshotId)?.requiredScopes ?? []),
                ]),
              ],
              runId: null,
              leaseUntil: null,
              nextCheckAt: row.status === 'PAUSED' ? null : now(),
              status: row.status === 'PAUSED' ? 'PAUSED' : 'RUNNING',
              lastError: null,
            },
            row.revision,
          );
        });
      },
      archive(raw: unknown, context: StrategyControlContext) {
        access(context, [], true);
        const input = StrategyArchiveInputSchema.parse(raw);
        return repo.transaction(() => {
          const head = repo.getHead(input.strategyId);
          check(head, 'STRATEGY_NOT_FOUND', '策略不存在。', 404);
          access(context, head.requiredScopes, true);
          check(
            head.version === input.expectedVersion,
            'VERSION_CONFLICT',
            '策略已出现新版本。',
            409,
          );
          check(
            !repo
              .listMonitors()
              .some((row) => row.strategyId === head.id && row.status !== 'ENDED'),
            'MONITOR_MUST_END',
            '请先明确结束此策略的所有监控再归档。',
            409,
          );
          const existing = repo.getArchive(head.id);
          if (existing) return existing;
          checkpoint(context);
          const archived = repo.saveArchive({
            strategyId: head.id,
            headVersion: head.version,
            headVersionId: head.versionId,
            archivedAt: now(),
            authority: 'HUMAN_UI',
            requiredScopes: head.requiredScopes,
            versionsPreserved: true,
            backtestsPreserved: true,
            ordersPreserved: true,
          });
          repo.audit({
            operation: 'strategy.archived',
            strategyId: head.id,
            strategyVersionId: head.versionId,
          });
          return archived;
        });
      },
    },
    system: {
      async tick(context: StrategyControlContext, limit = dependencies.maxActiveMonitors) {
        access(context);
        const traceId = DiagnosticIdSchema.optional().parse(context.traceId);
        check(
          Number.isSafeInteger(limit) && limit > 0 && limit <= dependencies.maxActiveMonitors,
          'INVALID_TICK_LIMIT',
          '单次监控预算无效。',
        );
        const claims = repo.transaction(() => {
          checkpoint(context);
          const time = dependencies.now();
          return repo
            .listMonitors()
            .filter(
              (row) =>
                active(row) &&
                allowed(row.requiredScopes, context) &&
                Date.parse(row.nextCheckAt ?? '') <= time &&
                (!row.leaseUntil || Date.parse(row.leaseUntil) <= time),
            )
            .slice(0, limit)
            .map((row) => {
              const runId = dependencies.createId();
              const diagnostics = RunDiagnosticsSchema.parse(
                createRunDiagnostics({
                  taskId: runId,
                  traceId,
                  now: time,
                  manual: false,
                  accountId: row.accountId,
                }),
              );
              const claim = repo.saveMonitor(
                {
                  ...row,
                  runId,
                  diagnostics,
                  leaseUntil: new Date(time + dependencies.leaseMs).toISOString(),
                },
                row.revision,
              );
              repo.audit({
                operation: 'strategy.monitor.run',
                monitorId: row.id,
                strategyVersionId: row.strategyVersionId,
                status: 'STARTED',
                diagnostics,
              });
              return claim;
            });
        });
        return Promise.all(claims.map((row) => evaluate(row, context)));
      },
    },
  };
}

export type StrategyControls = {
  list(context: StrategyControlContext): StrategyMonitor[];
  get(raw: unknown, context: StrategyControlContext): StrategyMonitor;
  human: {
    saveSnapshot(
      raw: unknown,
      context: StrategyControlContext,
    ): {
      id: string;
      name: string;
      asOf: string;
      immutable: true;
      authority: 'USER_SUPPLIED_RULE_DATA';
      liveMarketData: false;
    };
    start(raw: unknown, context: StrategyControlContext): StrategyMonitor;
    pause: (raw: unknown, context: StrategyControlContext) => StrategyMonitor;
    resume: (raw: unknown, context: StrategyControlContext) => StrategyMonitor;
    end: (raw: unknown, context: StrategyControlContext) => StrategyMonitor;
    replaceSnapshot(raw: unknown, context: StrategyControlContext): StrategyMonitor;
    archive(raw: unknown, context: StrategyControlContext): StrategyArchive;
  };
  system: {
    tick(context: StrategyControlContext, limit?: number): Promise<(StrategyMonitor | null)[]>;
  };
};
