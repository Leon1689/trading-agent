import { dailyAttribution } from './daily-attribution.ts';
import { nextDailyOccurrence, latestDailyOccurrence } from '../../domain/src/daily-schedule.ts';
import { jobFailureDelay, publicJob, quoteForCondition } from '../../domain/src/assistant-jobs.ts';
import type {
  AssistantJobPorts,
  ConditionQuote,
  ConditionRecord,
  ConditionResult,
  JobBody,
  JobInput,
  JobRecord,
  JobResult,
  PublicJob,
} from '../../domain/src/assistant-jobs.ts';
import type { HoldingsSnapshot } from '../../domain/src/investment-assistant.ts';
import { createRunDiagnostics, withSnapshotDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';

/** Leased local research jobs can draft conditional previews, never confirm or submit. */
export class AssistantJobService {
  private readonly ports: AssistantJobPorts;
  constructor(ports: AssistantJobPorts) {
    this.ports = ports;
  }

  configure(input: JobInput): PublicJob {
    const prior = input.id ? this.ports.jobs.require(input.id) : null;
    if (prior && prior.revision !== input.revision)
      throw this.ports.fail('VERSION_CONFLICT', '任务版本已变化。', 409);
    if (
      prior &&
      (input.kind !== prior.kind ||
        (input.accountId !== undefined && input.accountId !== prior.accountId) ||
        (input.conditionId !== undefined && input.conditionId !== prior.conditionId))
    )
      throw this.ports.fail('INVALID_JOB', '现有任务不能换绑账户或规则；请创建新任务。');
    const dailySchedule =
      input.dailySchedule === undefined ? (prior?.dailySchedule ?? null) : input.dailySchedule;
    if (dailySchedule && input.kind !== 'HOLDINGS_BRIEF')
      throw this.ports.fail('INVALID_JOB', '日历时间仅用于持仓简报。');
    if (dailySchedule && input.intervalMs !== undefined && input.intervalMs !== 86_400_000)
      throw this.ports.fail('INVALID_JOB', '每日时间不能同时设置不同的间隔。');
    // Daily schedules use one day as the failure-backoff base, not as their calendar cadence.
    const intervalMs = dailySchedule ? 86_400_000 : (input.intervalMs ?? prior?.intervalMs);
    if (intervalMs === undefined || intervalMs < this.ports.settings.minIntervalMs)
      throw this.ports.fail('INVALID_INTERVAL', '任务周期必须符合调度器的最小间隔，最长30天。');
    const kind = prior?.kind ?? input.kind;
    let binding:
      | Pick<Extract<JobBody, { kind: 'HOLDINGS_BRIEF' }>, 'kind' | 'accountId' | 'conditionId'>
      | Pick<Extract<JobBody, { kind: 'CONDITION' }>, 'kind' | 'accountId' | 'conditionId'>;
    if (kind === 'HOLDINGS_BRIEF') {
      const accountId = prior?.accountId ?? input.accountId;
      if (!accountId || (input.enabled && !this.ports.allowedAccountIds().includes(accountId)))
        throw this.ports.fail('ACCOUNT_SCOPE', '请选择已配置的券商只读账户。', 403);
      if (input.conditionId !== undefined)
        throw this.ports.fail('INVALID_JOB', '持仓任务不能绑定条件规则。');
      binding = { kind, accountId, conditionId: null };
    } else {
      const conditionId = prior?.conditionId ?? input.conditionId;
      if (!conditionId || input.accountId !== undefined)
        throw this.ports.fail('INVALID_JOB', '条件任务须绑定规则，不能绑定券商账户。');
      const rule = this.ports.conditions.get(conditionId);
      if (input.enabled && rule.status !== 'ARMED')
        throw this.ports.fail('CONDITION_STATE', '条件规则不再等待触发。', 409);
      binding = { kind, accountId: null, conditionId };
    }
    return publicJob(
      this.ports.jobs.save(
        prior?.id ?? this.ports.newId(),
        {
          ...prior,
          ...binding,
          intervalMs,
          dailySchedule,
          enabled: input.enabled,
          nextRunAt: dailySchedule
            ? nextDailyOccurrence(
                dailySchedule,
                Math.max(
                  this.ports.now(),
                  prior?.lastScheduledFor ? Date.parse(prior.lastScheduledFor) : 0,
                ),
              )
            : this.ports.now(),
          runId: null,
          leaseUntil: 0,
          failures: 0,
          lastError: null,
          requiredScopes:
            kind === 'HOLDINGS_BRIEF' ? ['broker', 'portfolio', 'market'] : ['portfolio', 'market'],
          orderSubmitted: false,
        },
        prior?.revision ?? 0,
      ),
    );
  }
  private requireAccount(accountId: string): void {
    if (!this.ports.allowedAccountIds().includes(accountId))
      throw this.ports.fail('ACCOUNT_SCOPE', '账户不再位于只读白名单。', 403);
  }
  private current(claim: JobRecord): JobRecord {
    const row = this.ports.jobs.require(claim.id);
    if (
      !row.enabled ||
      row.runId !== claim.runId ||
      row.revision !== claim.revision ||
      row.leaseUntil <= this.ports.now()
    )
      throw this.ports.fail('JOB_SUPERSEDED', '任务已暂停或本次结果已过期。', 409);
    return row;
  }
  private claim(id: string, manual: boolean, traceId?: string): JobRecord | null {
    return this.ports.transaction(() => {
      const row = this.ports.jobs.require(id);
      if (
        !row.enabled ||
        row.leaseUntil > this.ports.now() ||
        (!manual && row.nextRunAt > this.ports.now())
      )
        return null;
      const runId = this.ports.newId();
      const diagnostics = createRunDiagnostics({
        taskId: runId,
        traceId,
        now: this.ports.now(),
        manual,
        accountId: row.accountId,
      });
      const claimed = this.ports.jobs.save(
        id,
        { ...row, runId, diagnostics, leaseUntil: this.ports.now() + 180_000 },
        row.revision,
      );
      this.ports.audit.record(id, diagnostics, 'STARTED');
      return claimed;
    });
  }
  private async quote(
    rule: ConditionRecord,
    signal: AbortSignal,
    diagnostics: RunDiagnostics,
  ): Promise<ConditionQuote> {
    const order = rule.legs[0]?.order;
    if (!order) throw this.ports.fail('QUOTE_IDENTITY', '规则缺少可核对的委托标的。');
    const envelope =
      order.assetClass === 'OPTION'
        ? await this.ports.quotes.options(
            {
              symbol: order.contract.underlying,
              from: order.contract.expiration,
              to: order.contract.expiration,
              right: order.contract.right,
              limit: 100,
            },
            signal,
            diagnostics,
          )
        : await this.ports.quotes.stock(order.symbol, signal, diagnostics);
    return quoteForCondition(rule, envelope, this.ports.fail);
  }
  async run(
    id: string,
    signal?: AbortSignal,
    manual = false,
    traceId?: string,
  ): Promise<JobResult> {
    const claim = this.claim(id, manual, traceId);
    if (!claim) return { id, skipped: true };
    if (!claim.diagnostics)
      throw this.ports.fail('JOB_DIAGNOSTICS_INVALID', '本次任务缺少追踪记录。');
    let diagnostics = claim.diagnostics;
    const timeout = this.ports.timeout(90_000);
    const combined = signal ? this.ports.combine([timeout, signal]) : timeout;
    try {
      combined.throwIfAborted();
      let snapshot: HoldingsSnapshot | undefined;
      let report: Record<string, unknown> | undefined;
      let quote: ConditionQuote | undefined;
      let rule: ConditionRecord | undefined;
      if (claim.kind === 'HOLDINGS_BRIEF') {
        this.requireAccount(claim.accountId);
        const envelope = await this.ports.snapshots.read(claim.accountId, combined, diagnostics);
        combined.throwIfAborted();
        this.current(claim);
        this.requireAccount(claim.accountId);
        if (envelope.data.accountId !== claim.accountId)
          throw this.ports.fail('ACCOUNT_SCOPE', '快照账户不匹配。');
        diagnostics = withSnapshotDiagnostics(diagnostics, {
          ...envelope,
          accountId: claim.accountId,
        });
        snapshot = {
          ...envelope,
          id: this.ports.newId(),
          immutable: true,
          accountId: claim.accountId,
        };
        report = await this.ports.holdings.research(
          this.ports.holdings.analyze(snapshot),
          combined,
          diagnostics,
        );
      } else {
        rule = this.ports.conditions.get(claim.conditionId);
        if (rule.status !== 'ARMED')
          throw this.ports.fail('CONDITION_STATE', '规则已触发或取消。', 409);
        if (Date.parse(rule.expiresAt) > this.ports.now())
          quote = await this.quote(rule, combined, diagnostics);
      }
      combined.throwIfAborted();
      this.current(claim);
      let result: ConditionResult | undefined;
      if (claim.kind === 'CONDITION' && rule && claim.runId) {
        // No asynchronous step occurs after the lease fence and before local evaluation.
        if (!quote) {
          const current = this.ports.conditions.get(rule.id);
          if (current.revision !== rule.revision)
            throw this.ports.fail('CONDITION_STATE', '规则已更新。', 409);
          this.ports.conditions.expire(current);
          result = { matched: false, expired: true };
        } else {
          result = this.ports.conditions.evaluate({
            id: rule.id,
            revision: rule.revision,
            eventId: claim.runId,
            quote,
          });
          if (result.draft) {
            const { confirmationToken: _confirmation, ...draft } = result.draft;
            result = { ...result, draft };
          }
        }
      }
      return this.ports.transaction(() => {
        const current = this.current(claim);
        if (claim.kind === 'HOLDINGS_BRIEF') this.requireAccount(claim.accountId);
        const completedAt = this.ports.now();
        const scheduledFor =
          !manual && current.dailySchedule
            ? new Date(latestDailyOccurrence(current.dailySchedule, completedAt)).toISOString()
            : null;
        const finished = result?.matched || result?.expired || false;
        let reportId: string | null = null;
        if (snapshot && report) {
          this.ports.snapshots.save(snapshot);
          reportId = this.ports.reports.create({
            ...report,
            diagnostics,
            accountId: snapshot.accountId,
            snapshotId: snapshot.id,
            delivery: {
              trigger: manual ? 'MANUAL' : 'SCHEDULED',
              scheduledFor,
              schedule: current.dailySchedule ?? null,
            },
            dailyContribution: dailyAttribution({ ...snapshot, revision: 1 }, completedAt),
            nextActions: [
              '核对快照来源、时点、币种和持仓覆盖。',
              '阅读持仓相关事件的原始来源；未取得的事件不视为没有事件。',
              '需要交易时先讨论并生成草稿，再由本人在界面逐笔确认。',
            ],
            requiredScopes: ['broker', 'portfolio', 'market'],
            immutable: true,
          }).id;
        }
        const next = this.ports.jobs.save(
          id,
          {
            ...current,
            diagnostics,
            enabled: !finished,
            runId: null,
            leaseUntil: 0,
            failures: 0,
            lastError: null,
            lastRunAt: new Date(this.ports.now()).toISOString(),
            nextRunAt: current.dailySchedule
              ? manual
                ? current.nextRunAt
                : nextDailyOccurrence(current.dailySchedule, completedAt)
              : completedAt + current.intervalMs,
            ...(scheduledFor ? { lastScheduledFor: scheduledFor } : {}),
            reportId: reportId ?? current.reportId ?? null,
            lastResult: result ?? null,
          },
          current.revision,
        );
        if (reportId || finished)
          this.ports.notifications.create({
            kind: claim.kind,
            jobId: id,
            diagnostics,
            reportId,
            conditionId: claim.conditionId,
            requiredScopes: claim.requiredScopes,
            read: false,
            createdAt: new Date(this.ports.now()).toISOString(),
            message: reportId
              ? '持仓研究简报已生成。'
              : result?.matched
                ? '条件已触发，生成本地待确认草稿。'
                : '条件规则已过期。',
          });
        this.ports.audit.record(id, diagnostics, 'OK');
        return publicJob(next);
      });
    } catch (error) {
      try {
        this.current(claim);
      } catch {
        this.ports.audit.record(id, diagnostics, 'DISCARDED', 'JOB_SUPERSEDED');
        return { id, discarded: true };
      }
      return this.ports.transaction(() => {
        const current = this.current(claim);
        const failures = current.failures + 1;
        const code = timeout.aborted
          ? 'JOB_TIMEOUT'
          : signal?.aborted
            ? 'JOB_ABORTED'
            : this.ports.failureCode(error);
        const next = this.ports.jobs.save(
          id,
          {
            ...current,
            diagnostics,
            enabled: failures < 5,
            runId: null,
            leaseUntil: 0,
            failures,
            lastError: { code, message: '本次任务未完成，未自动提交订单。' },
            nextRunAt:
              current.dailySchedule && manual
                ? current.nextRunAt
                : this.ports.now() + jobFailureDelay(current.intervalMs, failures),
          },
          current.revision,
        );
        if (failures === 1 || failures === 5)
          this.ports.notifications.create({
            kind: 'ASSISTANT_JOB_ERROR',
            jobId: id,
            diagnostics,
            requiredScopes: claim.requiredScopes,
            read: false,
            createdAt: new Date(this.ports.now()).toISOString(),
            code,
            paused: failures === 5,
          });
        this.ports.audit.record(id, diagnostics, signal?.aborted ? 'ABORTED' : 'FAILED', code);
        return publicJob(next);
      });
    }
  }
  async tick(signal?: AbortSignal): Promise<JobResult[]> {
    const results: JobResult[] = [];
    for (const row of this.ports.jobs.due(this.ports.now(), this.ports.settings.listLimit)) {
      signal?.throwIfAborted();
      results.push(await this.run(row.id, signal));
    }
    return results;
  }
  list(): { backgroundEnabled: boolean; requiresRunningServer: boolean; items: PublicJob[] } {
    return {
      backgroundEnabled: this.ports.settings.backgroundEnabled,
      requiresRunningServer: true,
      items: this.ports.jobs.list(this.ports.settings.listLimit).map(publicJob),
    };
  }
}
