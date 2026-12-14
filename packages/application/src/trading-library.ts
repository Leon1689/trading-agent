import type { TaskJson, TaskDocument } from '../../domain/src/trading-task-ports.ts';
import {
  ArchivedSeriesSchema,
  BacktestArchiveInputSchema,
  LibraryIdSchema,
  LibraryListSchema,
  StrategyLibraryListSchema,
} from '../../contracts/src/trading-library.ts';
import type { TradingLibraryDependencies } from '../../domain/src/trading-library.ts';
import type {
  BacktestArchiveInput,
  BacktestArchiveRecord,
  TaskContext,
  TaskStrategyVersion,
} from '../../domain/src/trading-task-ports.ts';

function permitted(scopes: readonly string[], context: TaskContext): boolean {
  return scopes.every((scope) => context.allowedScopes.includes(scope));
}

/** Read views and append-only backtest archives; there is no order or scheduler capability. */
export function createTradingLibrary(dependencies: TradingLibraryDependencies): TradingLibrary {
  function check(
    condition: unknown,
    code: string,
    message: string,
    status = 400,
  ): asserts condition {
    if (!condition) throw dependencies.createError(code, message, status);
  }
  function access(context: TaskContext, requiredScopes: readonly string[] = []): void {
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
    check(
      permitted(['portfolio', ...requiredScopes], context),
      'SCOPE_DENIED',
      '此资料需要本轮尚未授权的范围。',
      403,
    );
  }
  function strategyView(row: TaskStrategyVersion): StrategyView {
    return {
      id: row.id,
      strategyId: row.strategyId,
      versionId: row.id,
      version: row.version,
      fields: row.fields,
      parameterSources: row.parameterSources,
      ...(row.parameterOrigins ? { parameterOrigins: row.parameterOrigins } : {}),
      requiredScopes: row.requiredScopes,
      status: row.status,
      running: false as const,
    };
  }
  function backtestView(row: BacktestArchiveRecord): BacktestView {
    return {
      id: row.id,
      createdAt: row.createdAt,
      immutable: row.immutable,
      strategyVersionId: row.strategyVersionId,
      input: row.input,
      result: row.output,
      manifest: row.manifest,
      sources: row.sources,
      dataAuthority: row.dataAuthority,
      requiredScopes: row.requiredScopes,
    };
  }
  return {
    strategies: {
      list(input: unknown, context: TaskContext) {
        access(context);
        const { limit, offset, state } = StrategyLibraryListSchema.parse(input);
        return dependencies.repository
          .listHeads()
          .filter(
            (head) =>
              permitted(head.requiredScopes, context) &&
              (state === 'ALL' ||
                Boolean(dependencies.repository.getArchive?.(head.id)) === (state === 'ARCHIVED')),
          )
          .flatMap((head) => {
            const row = dependencies.repository.getVersion(head.versionId);
            if (!row || !permitted(row.requiredScopes, context)) return [];
            return [
              {
                ...strategyView(row),
                id: head.id,
                versionId: row.id,
                archivedAt: dependencies.repository.getArchive?.(head.id)?.archivedAt ?? null,
              },
            ];
          })
          .slice(offset, offset + limit);
      },
      get(input: unknown, context: TaskContext) {
        access(context);
        const { id } = LibraryIdSchema.parse(input);
        const head = dependencies.repository.getHead(id);
        if (head) access(context, head.requiredScopes);
        const row = dependencies.repository.getVersion(head?.versionId ?? id);
        check(row, 'NOT_FOUND', '策略版本不存在。', 404);
        access(context, row.requiredScopes);
        const current = head ?? dependencies.repository.getHead(row.strategyId);
        const headVisible = current !== null && permitted(current.requiredScopes, context);
        const versions = dependencies.repository
          .listVersions(row.strategyId)
          .filter((version) => permitted(version.requiredScopes, context))
          .map((version) => ({ id: version.id, version: version.version, status: version.status }));
        return {
          ...strategyView(row),
          archivedAt: dependencies.repository.getArchive?.(row.strategyId)?.archivedAt ?? null,
          headVersionId: headVisible ? current.versionId : null,
          isLatest: headVisible ? row.id === current.versionId : null,
          versions,
        };
      },
    },
    backtests: {
      list(input: unknown, context: TaskContext) {
        access(context);
        const { limit, offset } = LibraryListSchema.parse(input);
        return dependencies.repository
          .listBacktests()
          .filter((row) => permitted(row.requiredScopes, context))
          .slice(offset, offset + limit)
          .map((row) => ({
            id: row.id,
            createdAt: row.createdAt,
            immutable: true as const,
            strategyVersionId: row.strategyVersionId,
            capital: row.input.initialCapital ?? null,
            dataAuthority: row.dataAuthority,
            metrics: row.output.metrics ?? null,
            manifest: row.manifest,
            requiredScopes: row.requiredScopes,
          }));
      },
      get(input: unknown, context: TaskContext) {
        access(context);
        const { id } = LibraryIdSchema.parse(input);
        const row = dependencies.repository.getBacktest(id);
        check(row, 'NOT_FOUND', '回测记录不存在。', 404);
        access(context, row.requiredScopes);
        return backtestView(row);
      },
    },
    saveRun(input: BacktestArchiveInput, context: TaskContext): BacktestArchiveRecord {
      access(context);
      const parsed = BacktestArchiveInputSchema.parse(input);
      const version =
        parsed.strategyVersionId === null
          ? null
          : dependencies.repository.getVersion(parsed.strategyVersionId);
      if (parsed.strategyVersionId !== null)
        check(version, 'STRATEGY_NOT_FOUND', '回测绑定的精确策略版本不存在。', 404);
      const requiredScopes = [
        ...new Set(['portfolio', ...parsed.requiredScopes, ...(version?.requiredScopes ?? [])]),
      ];
      access(context, requiredScopes);
      const series = ArchivedSeriesSchema.parse(parsed.input.series);
      const manifest = {
        algorithm: 'sha256' as const,
        inputHash: dependencies.hash(parsed.input),
        outputHash: dependencies.hash(parsed.output),
        series: Object.entries(series).map(([symbol, points]) => ({
          symbol,
          observations: points.length,
          from: points[0]!.date,
          to: points[points.length - 1]!.date,
          hash: dependencies.hash(points),
        })),
      };
      const record: BacktestArchiveRecord = {
        ...parsed,
        requiredScopes,
        id: dependencies.createId(),
        createdAt: new Date(dependencies.now()).toISOString(),
        immutable: true,
        manifest,
      };
      access(context, requiredScopes);
      return dependencies.repository.saveBacktest(record);
    },
  };
}

export interface StrategyView {
  id: string;
  strategyId: string;
  versionId: string;
  version: number;
  fields: TaskDocument;
  parameterSources: Record<string, 'USER' | 'PROPOSED'>;
  parameterOrigins?: TaskStrategyVersion['parameterOrigins'];
  requiredScopes: string[];
  status: 'NEEDS_INPUT' | 'READY';
  running: false;
}
export interface BacktestView {
  id: string;
  createdAt: string;
  immutable: true;
  strategyVersionId: string | null;
  input: TaskDocument;
  result: TaskDocument;
  manifest: BacktestArchiveRecord['manifest'];
  sources: BacktestArchiveRecord['sources'];
  dataAuthority: string;
  requiredScopes: string[];
}
export interface TradingLibrary {
  strategies: {
    list(input: unknown, context: TaskContext): Array<StrategyView & { archivedAt: string | null }>;
    get(
      input: unknown,
      context: TaskContext,
    ): StrategyView & {
      archivedAt: string | null;
      headVersionId: string | null;
      isLatest: boolean | null;
      versions: Array<{ id: string; version: number; status: 'NEEDS_INPUT' | 'READY' }>;
    };
  };
  backtests: {
    list(
      input: unknown,
      context: TaskContext,
    ): Array<
      Pick<
        BacktestView,
        | 'id'
        | 'createdAt'
        | 'immutable'
        | 'strategyVersionId'
        | 'dataAuthority'
        | 'manifest'
        | 'requiredScopes'
      > & { capital: TaskJson; metrics: TaskJson }
    >;
    get(input: unknown, context: TaskContext): BacktestView;
  };
  saveRun(input: BacktestArchiveInput, context: TaskContext): BacktestArchiveRecord;
}
