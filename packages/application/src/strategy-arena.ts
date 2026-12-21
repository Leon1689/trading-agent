import { comparePaperCloses } from './strategy-paper-close.ts';
import { compareSavedPaper } from './strategy-paper-check.ts';
import type { SavedPaperContext } from './strategy-paper-check.ts';
import { settlementIssue } from '../../domain/src/strategy-settlement.ts';
import { adjustedStrategyPerformance } from '../../domain/src/strategy-flow-adjustment.ts';
import {
  StrategyRecordImportSchema,
  StrategyRecordImportResultSchema,
} from '../../contracts/src/strategy-records.ts';
import type { StrategyRecord } from '../../contracts/src/strategy-records.ts';
import { observedSeriesIssue } from '../../domain/src/strategy-records.ts';
import {
  ArenaListSchema,
  ArenaHistorySchema,
  ArenaHistoryResultSchema,
  ArenaDetailSchema,
  ArenaFollowSchema,
  ArenaListResultSchema,
  ArenaDetailResultSchema,
  ArenaFollowResultSchema,
} from '../../contracts/src/strategy-arena.ts';
import type { ArenaRun, ArenaRow } from '../../contracts/src/strategy-arena.ts';
import { arenaPerformance } from '../../domain/src/strategy-arena.ts';
import { sourceTime } from '../../domain/src/value-account.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
export interface ArenaContext extends SavedPaperContext {
  authority: string;
  signal?: AbortSignal;
}
export interface ArenaRepository {
  now(): number;
  listRuns(): ArenaRun[];
  createdAt(strategyId: string, scopes: readonly string[]): string | null;
  recordVersion(id: string): { strategyId: string; requiredScopes: readonly string[] } | null;
  saveRecord(
    record: StrategyRecord,
    runId: string,
    fingerprint: string,
    createdAt: string,
  ): boolean;
  follow(strategyId: string): { followed: boolean; revision: number };
  saveFollow(
    strategyId: string,
    followed: boolean,
    revision: number,
  ): { followed: boolean; revision: number };
  transaction<T>(work: () => T): T;
  audit(event: {
    operation: string;
    strategyId: string;
    followed?: boolean;
    revision?: number;
    runId?: string;
  }): void;
}
export function createStrategyArena(
  repo: ArenaRepository,
  hash: (value: unknown) => string,
): StrategyArena {
  function access(scopes: readonly string[], context: ArenaContext): void {
    context.signal?.throwIfAborted();
    if (context.authority !== 'HUMAN_UI')
      throw new TradingError('HUMAN_REQUIRED', '策略研究入口需要本人界面身份。', 403);
    if (!scopes.includes('portfolio'))
      throw new TradingError('SCOPE_DENIED', '请单独允许私人研究与策略。', 403);
  }
  function visible(scopes: readonly string[]): ArenaRun[] {
    return repo.listRuns().filter((run) => run.requiredScopes.every((s) => scopes.includes(s)));
  }
  function row(run: ArenaRun, range: { from: string; to: string } | null): ArenaRow {
    const follow = repo.follow(run.strategyId);
    const observedRange =
      run.kind === 'BACKTEST'
        ? range
        : (range ?? {
            from: run.points[0]?.date ?? '',
            to: run.points.at(-1)?.date ?? '',
          });
    const performance = run.performanceMissing
      ? null
      : run.adjustedValuations
        ? adjustedStrategyPerformance(run.adjustedValuations, observedRange)
        : arenaPerformance(run.points, run.initialCapital, observedRange);
    return {
      strategyId: run.strategyId,
      runId: run.runId,
      versionId: run.versionId,
      version: run.version,
      name: run.name,
      createdAt: run.createdAt,
      kind: run.kind,
      dataAuthority: run.dataAuthority,
      currency: run.currency,
      followed: follow.followed,
      followRevision: follow.revision,
      performance,
      missing: performance
        ? null
        : (run.performanceMissing ??
          (run.adjustedValuations
            ? '所选区间估值边界不完整、存在非正区间起点或计算超限；现金流调整收益保持未知。'
            : '所选区间缺少精确起止收盘估值，或起点净值不为正；不填补、不排序为零收益。')),
    };
  }
  return {
    importRecord(raw: unknown, context: ArenaContext) {
      const input = StrategyRecordImportSchema.parse(raw);
      access(input.allowedScopes, context);
      const record = input.record;
      const version = repo.recordVersion(record.versionId);
      if (
        !version ||
        !version.requiredScopes.every((s) => new Set<string>(input.allowedScopes).has(s))
      )
        throw new TradingError(
          'STRATEGY_RESEARCH_NOT_FOUND',
          '策略版本不存在或尚未授权读取。',
          404,
        );
      if (record.kind === 'ACTUAL' && !input.allowedScopes.includes('broker'))
        throw new TradingError('SCOPE_DENIED', '实际记录需要单独允许券商数据范围。', 403);
      const issue = observedSeriesIssue(record) ?? settlementIssue(record);
      if (issue) throw new TradingError('INVALID_STRATEGY_RECORD', issue, 400);
      const runId =
        'observed-' +
        hash({ versionId: record.versionId, kind: record.kind, sourceId: record.sourceId });
      const fingerprint = hash(record);
      return repo.transaction(() => {
        context.signal?.throwIfAborted();
        const now = repo.now();
        const observed = sourceTime(record.asOf);
        if (observed === null || !Number.isSafeInteger(now) || observed > now)
          throw new TradingError('INVALID_STRATEGY_RECORD', '来源时点无效或晚于当前时间。', 400);
        const deduplicated = repo.saveRecord(
          record,
          runId,
          fingerprint,
          new Date(now).toISOString(),
        );
        if (!deduplicated)
          repo.audit({
            operation: 'strategy.research.import',
            strategyId: version.strategyId,
            runId,
          });
        return StrategyRecordImportResultSchema.parse({
          strategyId: version.strategyId,
          runId,
          kind: record.kind,
          deduplicated,
        });
      });
    },
    list(raw: unknown, context: ArenaContext) {
      const input = ArenaListSchema.parse(raw);
      access(input.allowedScopes, context);
      const latest = new Map<string, ArenaRun>();
      for (const run of visible(input.allowedScopes)
        .filter((run) => run.kind === input.kind)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.runId.localeCompare(b.runId)))
        if (!latest.has(run.strategyId)) latest.set(run.strategyId, run);
      const rows = [...latest.values()]
        .map((run) => row(run, input.range))
        .filter((r) => input.filter === 'ALL' || r.followed)
        .filter(
          (r) =>
            input.returnFilter === 'ALL' ||
            (r.performance !== null &&
              (input.returnFilter === 'GAIN'
                ? r.performance.totalReturn > 0
                : r.performance.totalReturn < 0)),
        );
      rows.sort((a, b) =>
        input.sort === 'RETURN'
          ? (a.performance === null ? 1 : 0) - (b.performance === null ? 1 : 0) ||
            (b.performance?.totalReturn ?? 0) - (a.performance?.totalReturn ?? 0) ||
            a.strategyId.localeCompare(b.strategyId)
          : a.name.localeCompare(b.name) || a.strategyId.localeCompare(b.strategyId),
      );
      const snapshot = hash({
        range: input.range,
        kind: input.kind,
        filter: input.filter,
        returnFilter: input.returnFilter,
        sort: input.sort,
        rows,
      });
      if (input.expectedSnapshot && input.expectedSnapshot !== snapshot)
        throw new TradingError('ARENA_CHANGED', '研究榜单已变化，请刷新后重新分页。', 409);
      context.signal?.throwIfAborted();
      return ArenaListResultSchema.parse({
        source: 'LOCAL_RESEARCH',
        kind: input.kind,
        range: input.range,
        snapshot,
        total: rows.length,
        limit: input.limit,
        offset: input.offset,
        rows: rows.slice(input.offset, input.offset + input.limit),
      });
    },
    history(raw: unknown, context: ArenaContext) {
      const input = ArenaHistorySchema.parse(raw);
      access(input.allowedScopes, context);
      const rows = visible(input.allowedScopes)
        .filter((run) => run.strategyId === input.strategyId && run.kind === input.kind)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.runId.localeCompare(b.runId))
        .map((run) => ({
          runId: run.runId,
          versionId: run.versionId,
          version: run.version,
          createdAt: run.createdAt,
          currency: run.currency,
          dataAuthority: run.dataAuthority,
          range: { from: run.points[0]?.date, to: run.points.at(-1)?.date },
          source: run.sources[0]?.source ?? null,
          reconciled: !!run.reconciliation,
        }));
      const snapshot = hash({ strategyId: input.strategyId, kind: input.kind, rows });
      if (input.expectedSnapshot && input.expectedSnapshot !== snapshot)
        throw new TradingError('ARENA_CHANGED', '固定记录已变化，请重新读取历史。', 409);
      context.signal?.throwIfAborted();
      return ArenaHistoryResultSchema.parse({
        strategyId: input.strategyId,
        kind: input.kind,
        snapshot,
        total: rows.length,
        limit: input.limit,
        offset: input.offset,
        rows: rows.slice(input.offset, input.offset + input.limit),
      });
    },
    detail(raw: unknown, context: ArenaContext) {
      const input = ArenaDetailSchema.parse(raw);
      if (
        (input.paperCheck || input.paperClose) &&
        !(['broker', 'compute', 'portfolio'] as const).every((s) => input.allowedScopes.includes(s))
      )
        throw new TradingError('SCOPE_DENIED', '请先允许只读账户、私人研究和计算。', 403);
      access(input.allowedScopes, context);
      const visibleRuns = visible(input.allowedScopes);
      const run = visibleRuns.find(
        (r) => r.strategyId === input.strategyId && r.runId === input.runId,
      );
      if (!run)
        throw new TradingError(
          'STRATEGY_RESEARCH_NOT_FOUND',
          '研究记录不存在或尚未授权读取。',
          404,
        );
      const summary = row(run, input.range);
      const availableRange = { from: run.points[0]?.date ?? '', to: run.points.at(-1)?.date ?? '' };
      const strategyCreatedAt = repo.createdAt(run.strategyId, input.allowedScopes);
      const createdDay = strategyCreatedAt?.slice(0, 10);
      const creationRange =
        createdDay &&
        createdDay < availableRange.to &&
        run.points.some((point) => point.date === createdDay)
          ? { from: createdDay, to: availableRange.to }
          : null;
      const range =
        run.kind === 'BACKTEST' ? summary.performance?.range : (input.range ?? availableRange);
      const points = range
        ? run.points.filter((p) => p.date >= range.from && p.date <= range.to)
        : [];
      const end = points.find((point) => point.date === range?.to);
      const trades = range
        ? run.trades.filter(
            (t) =>
              (input.range || run.kind !== 'BACKTEST'
                ? t.date > range.from
                : t.date >= range.from) && t.date <= range.to,
          )
        : [];
      const observedSymbols = new Set<string>();
      if (run.reconciliation) {
        for (const point of points) for (const p of point.positions) observedSymbols.add(p.symbol);
        for (const t of trades) observedSymbols.add(t.symbol);
      }
      context.signal?.throwIfAborted();
      const detail = ArenaDetailResultSchema.parse({
        range: input.range ?? availableRange,
        availableRange,
        strategyCreatedAt,
        creationRange,
        ...(run.reconciliation && range && points[0]?.date === range.from && end
          ? {
              reconciliation: {
                ...run.reconciliation,
                instruments: run.reconciliation.instruments.filter((x) =>
                  observedSymbols.has(x.symbol),
                ),
                balances: run.reconciliation.balances.filter(
                  (x) => x.date >= range.from && x.date <= range.to,
                ),
                otherCash: run.reconciliation.otherCash.filter(
                  (x) => x.date > range.from && x.date <= range.to,
                ),
              },
            }
          : {}),
        row: summary,
        sources: run.sources,
        points,
        trades,
        holdings: end?.positions ?? [],
        asOf: end?.date ?? null,
        ...(run.adjustedValuations && range
          ? {
              cashFlowAdjustment: {
                ...run.adjustedValuations.adjustment,
                flows: run.adjustedValuations.adjustment.flows.filter(
                  (flow) => flow.date > range.from && flow.date <= range.to,
                ),
              },
            }
          : {}),
      });
      if (input.paperClose)
        return {
          ...detail,
          paperClose: comparePaperCloses(detail, run, input.paperClose, context, repo.now()),
        };
      if (!input.paperCheck) return detail;
      return {
        ...detail,
        paperCheck: compareSavedPaper(
          detail,
          input.paperCheck,
          input.allowedScopes,
          context,
          repo.now(),
          visibleRuns,
        ),
      };
    },
    follow(raw: unknown, context: ArenaContext) {
      const input = ArenaFollowSchema.parse(raw);
      access(input.allowedScopes, context);
      return repo.transaction(() => {
        if (!visible(input.allowedScopes).some((r) => r.strategyId === input.strategyId))
          throw new TradingError(
            'STRATEGY_RESEARCH_NOT_FOUND',
            '研究记录不存在或尚未授权读取。',
            404,
          );
        const current = repo.follow(input.strategyId);
        if (current.revision !== input.revision)
          throw new TradingError('VERSION_CONFLICT', '关注状态已变化，请刷新后操作。', 409);
        context.signal?.throwIfAborted();
        if (current.followed === input.followed)
          return ArenaFollowResultSchema.parse({ strategyId: input.strategyId, ...current });
        const saved = repo.saveFollow(input.strategyId, input.followed, input.revision);
        repo.audit({
          operation: 'strategy.research.follow',
          strategyId: input.strategyId,
          ...saved,
        });
        return ArenaFollowResultSchema.parse({ strategyId: input.strategyId, ...saved });
      });
    },
  };
}

export interface StrategyArena {
  importRecord(
    raw: unknown,
    context: ArenaContext,
  ): ReturnType<typeof StrategyRecordImportResultSchema.parse>;
  list(raw: unknown, context: ArenaContext): ReturnType<typeof ArenaListResultSchema.parse>;
  history(raw: unknown, context: ArenaContext): ReturnType<typeof ArenaHistoryResultSchema.parse>;
  detail(raw: unknown, context: ArenaContext): ReturnType<typeof ArenaDetailResultSchema.parse>;
  follow(raw: unknown, context: ArenaContext): ReturnType<typeof ArenaFollowResultSchema.parse>;
}
