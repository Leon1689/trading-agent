import { StrategyVersionSchema } from '../../contracts/src/trading-library.ts';
import { readLocalStrategyRun } from './strategy-local-history-adapter.ts';
import { settlementIssue } from '../../domain/src/strategy-settlement.ts';
import { StrategyRecordStoredSchema } from '../../contracts/src/strategy-records.ts';
import type { StrategyRecord } from '../../contracts/src/strategy-records.ts';
import { observedSeriesIssue } from '../../domain/src/strategy-records.ts';
import { z } from 'zod';
import { createStrategyArena } from '../../application/src/strategy-arena.ts';
import { ArenaRunSchema, ArenaFollowRecordSchema } from '../../contracts/src/strategy-arena.ts';
import type { ArenaRun } from '../../contracts/src/strategy-arena.ts';
import { SqliteTradingLibraryRepository, archiveHash } from './trading-library-adapters.ts';
import type { TradingLibraryStore } from './trading-library-adapters.ts';
import type {
  BacktestArchiveRecord,
  TaskStrategyVersion,
} from '../../domain/src/trading-task-ports.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
interface ArenaStore extends TradingLibraryStore {
  transaction<T>(work: () => T): T;
  append(event: object): void;
}
const number = z.number().finite();
const date = z.iso.date();
const point = z.object({ date, value: number.nonnegative(), cash: number, quantity: number });
const ruleOutput = z.object({
  mode: z.literal('HISTORICAL_RULE_REPLAY'),
  rule: z.object({ tradeSymbol: z.string() }),
  equityCurve: z.array(point).min(2),
  fills: z.array(
    z.object({
      date,
      symbol: z.string(),
      action: z.enum(['BUY', 'SELL']),
      quantity: number.nonnegative(),
      fee: number.nonnegative(),
      reason: z.string(),
    }),
  ),
});
const portfolioOutput = z.object({
  equityCurve: z.array(z.object({ date, equity: number.nonnegative(), cash: number })).min(2),
  trades: z.array(
    z.object({
      date,
      symbol: z.string(),
      adjustedUnits: number,
      fee: number.nonnegative(),
      reason: z.string(),
    }),
  ),
});
function normalize(run: BacktestArchiveRecord, version: TaskStrategyVersion): ArenaRun {
  const input = z
    .object({
      initialCapital: number.positive(),
      currency: z
        .string()
        .regex(/^[A-Z]{3}$/)
        .optional(),
    })
    .parse(run.input);
  let points: ArenaRun['points'];
  let trades: ArenaRun['trades'];
  if (run.output.mode === 'HISTORICAL_RULE_REPLAY') {
    const output = ruleOutput.parse(run.output);
    points = output.equityCurve.map((p) => ({
      date: p.date,
      value: p.value,
      cash: p.cash,
      positions:
        p.quantity === 0
          ? []
          : [{ symbol: output.rule.tradeSymbol, quantity: p.quantity, unit: 'SHARES' }],
    }));
    trades = output.fills.map((t) => ({
      date: t.date,
      symbol: t.symbol,
      quantity: t.action === 'BUY' ? t.quantity : -t.quantity,
      unit: 'SHARES',
      fee: t.fee,
      reason: t.reason,
    }));
  } else {
    const output = portfolioOutput.parse(run.output);
    trades = output.trades.map((t) => ({
      date: t.date,
      symbol: t.symbol,
      quantity: t.adjustedUnits,
      unit: 'ADJUSTED_UNITS',
      fee: t.fee,
      reason: t.reason,
    }));
    const units = new Map<string, number>();
    let cursor = 0;
    points = output.equityCurve.map((p) => {
      while (cursor < trades.length) {
        const trade = trades[cursor];
        if (!trade || trade.date > p.date) break;
        units.set(trade.symbol, (units.get(trade.symbol) ?? 0) + trade.quantity);
        cursor++;
      }
      return {
        date: p.date,
        value: p.equity,
        cash: p.cash,
        positions: [...units.entries()]
          .filter(([, quantity]) => Math.abs(quantity) > 1e-10)
          .map(([symbol, quantity]) => ({ symbol, quantity, unit: 'ADJUSTED_UNITS' as const })),
      };
    });
  }
  if (
    points.some((p, i) => i > 0 && p.date <= (points[i - 1]?.date ?? '')) ||
    trades.some((t, i) => i > 0 && t.date < (trades[i - 1]?.date ?? '')) ||
    trades.some((t) => t.date < (points[0]?.date ?? '') || t.date > (points.at(-1)?.date ?? ''))
  )
    throw new TradingError('INVALID_RESEARCH_RECORD', '回测时间序列无效，请保留原数据。', 500);
  return ArenaRunSchema.parse({
    strategyId: version.strategyId,
    runId: run.id,
    versionId: version.id,
    version: version.version,
    name:
      typeof version.fields.name === 'string'
        ? version.fields.name
        : typeof version.fields.objective === 'string'
          ? version.fields.objective
          : version.strategyId,
    createdAt: run.createdAt,
    kind: 'BACKTEST',
    dataAuthority: run.dataAuthority,
    sources: run.sources,
    requiredScopes: [...new Set([...run.requiredScopes, ...version.requiredScopes])],
    currency: input.currency ?? null,
    initialCapital: input.initialCapital,
    points,
    trades,
  });
}
function normalizeObserved(
  record: StrategyRecord,
  runId: string,
  createdAt: string,
  version: TaskStrategyVersion,
  local = false,
): ArenaRun {
  const issue = observedSeriesIssue(record) ?? settlementIssue(record);
  if (issue)
    throw new TradingError('INVALID_STRATEGY_RECORD', '已保存策略记录无效，请保留原数据。', 500);
  const settlement = record.settlement;
  const contracts = new Set(
    settlement?.instruments.filter((x) => x.assetClass === 'OPTION').map((x) => x.symbol),
  );
  const prices = new Map(settlement?.executions.map((x) => [x.executionId, x.priceCents]));
  return ArenaRunSchema.parse({
    ...(settlement
      ? {
          positionValues: record.points.map((p) => ({
            date: p.date,
            values: p.positions.map(({ symbol, marketValueCents }) => ({
              symbol,
              marketValueCents,
            })),
          })),
          reconciliation: {
            basis: 'RECORD_INTERNAL',
            sourceRef: settlement.sourceRef,
            accountLabel: record.accountLabel,
            instruments: settlement.instruments,
            otherCash: settlement.otherCash,
            balances: record.points.map(({ date, cashCents, valueCents }) => ({
              date,
              cashCents,
              valueCents,
            })),
          },
        }
      : {}),
    strategyId: version.strategyId,
    runId,
    versionId: version.id,
    version: version.version,
    name: typeof version.fields.name === 'string' ? version.fields.name : version.strategyId,
    createdAt,
    kind: record.kind,
    ...(!local ? { importedAccountLabel: record.accountLabel } : {}),
    dataAuthority: local ? 'LOCAL_PAPER_FILLS' : 'USER_IMPORTED_RECORDS',
    requiredScopes: [
      ...new Set([
        ...version.requiredScopes,
        'portfolio',
        ...(record.kind === 'ACTUAL' ? ['broker'] : []),
        ...(local ? ['compute'] : []),
      ]),
    ],
    sources: [
      {
        label: record.sourceLabel + ' · ' + record.accountLabel,
        source: record.sourceId,
        asOf: record.asOf,
      },
    ],
    currency: record.currency,
    initialCapital: (record.points[0]?.valueCents ?? 0) / 100,
    ...(record.cashFlowAdjustment
      ? {
          adjustedValuations: {
            adjustment: record.cashFlowAdjustment,
            points: record.points.map((point) => ({
              date: point.date,
              valueCents: point.valueCents,
            })),
          },
        }
      : {}),
    ...(record.cashFlows === 'NONE_CONFIRMED' || record.cashFlowAdjustment
      ? {}
      : {
          performanceMissing:
            '现金流存在或尚未核对；展示原始估值、持仓和交易，不计算未经调整的收益与回撤。',
        }),
    points: record.points.map((point) => ({
      date: point.date,
      value: point.valueCents / 100,
      cash: point.cashCents / 100,
      positions: point.positions.map((position) => ({
        symbol: position.symbol,
        quantity: position.quantity,
        unit: contracts.has(position.symbol) ? 'CONTRACTS' : 'SHARES',
      })),
    })),
    trades: record.trades.map((trade) => ({
      date: trade.date,
      symbol: trade.symbol,
      quantity: trade.quantity,
      unit: contracts.has(trade.symbol) ? 'CONTRACTS' : 'SHARES',
      ...(settlement
        ? { priceCents: prices.get(trade.executionId), feeCents: trade.feeCents }
        : {}),
      fee: trade.feeCents / 100,
      reason: trade.reason,
      executionId: trade.executionId,
    })),
  });
}
export function createStrategyArenaAdapter(
  store: ArenaStore,
  now: () => number = Date.now,
): ReturnType<typeof createStrategyArena> {
  const library = new SqliteTradingLibraryRepository(store);
  function stored(id: string): ReturnType<typeof StrategyRecordStoredSchema.parse> | null {
    const value = store.get('strategyExecutionRecord', id);
    if (value == null) return null;
    const parsed = StrategyRecordStoredSchema.parse(value);
    const identity =
      'observed-' +
      archiveHash({
        versionId: parsed.record.versionId,
        kind: parsed.record.kind,
        sourceId: parsed.record.sourceId,
      });
    if (parsed.id !== id || identity !== id || archiveHash(parsed.record) !== parsed.fingerprint)
      throw new TradingError(
        'INVALID_STRATEGY_RECORD',
        '已保存记录身份或摘要不一致，请保留原数据。',
        500,
      );
    return parsed;
  }
  return createStrategyArena(
    {
      now,
      recordVersion: (id) => library.getVersion(id),
      createdAt: (strategyId, scopes) => {
        const id = strategyId + ':v1';
        if (id.length > 160) return null;
        // Revision 1 of the immutable first version has the timestamp of its original insert.
        const parsed = StrategyVersionSchema.extend({
          revision: z.literal(1),
          updatedAt: z.iso.datetime(),
        }).safeParse(store.get('taskStrategyVersion', id));
        if (
          !parsed.success ||
          parsed.data.version !== 1 ||
          parsed.data.id !== id ||
          parsed.data.strategyId !== strategyId ||
          !parsed.data.requiredScopes.every((scope) => scopes.includes(scope))
        )
          return null;
        return parsed.data.updatedAt;
      },
      saveRecord: (record, runId, fingerprint, createdAt) => {
        const previous = stored(runId);
        if (previous) {
          if (previous.fingerprint !== fingerprint)
            throw new TradingError(
              'RECORD_CONFLICT',
              '同一来源编号已有不同内容；请保留原记录，使用新的来源版本编号。',
              409,
            );
          return true;
        }
        store.put('strategyExecutionRecord', runId, { record, fingerprint, createdAt }, 0);
        return false;
      },
      listRuns: () => [
        ...z
          .array(z.object({ id: z.string() }))
          .parse(
            store.db
              .prepare('SELECT id FROM records WHERE kind=? ORDER BY updated_at DESC,id')
              .all('strategyLocalRun'),
          )
          .map(({ id }) => {
            const saved = readLocalStrategyRun(store, id);
            const version = saved ? library.getVersion(saved.record.versionId) : null;
            if (!saved || !version)
              throw new TradingError('INVALID_STRATEGY_RECORD', '仿真记录或版本缺失。', 500);
            return normalizeObserved(saved.record, id, saved.createdAt, version, true);
          }),
        ...z
          .array(z.object({ id: z.string() }))
          .parse(
            store.db
              .prepare('SELECT id FROM records WHERE kind=? ORDER BY updated_at DESC,id')
              .all('strategyExecutionRecord'),
          )
          .map(({ id }) => {
            const saved = stored(id);
            const version = saved ? library.getVersion(saved.record.versionId) : null;
            if (!saved || !version)
              throw new TradingError('INVALID_STRATEGY_RECORD', '记录或固定策略版本缺失。', 500);
            return normalizeObserved(saved.record, id, saved.createdAt, version);
          }),
        ...library.listBacktests().flatMap((run) => {
          if (!run.strategyVersionId) return [];
          const version = library.getVersion(run.strategyVersionId);
          if (!version)
            throw new TradingError(
              'INVALID_RESEARCH_RECORD',
              '回测策略版本缺失，请保留原数据。',
              500,
            );
          return [normalize(run, version)];
        }),
      ],
      follow: (id) => {
        const value = store.get('strategyResearchFollow', id);
        if (value === null) return { followed: false, revision: 0 };
        const row = ArenaFollowRecordSchema.parse(value);
        if (row.id !== id)
          throw new TradingError('INVALID_RESEARCH_RECORD', '关注记录身份无效。', 500);
        return { followed: row.followed, revision: row.revision };
      },
      saveFollow: (id, followed, revision) => {
        const row = ArenaFollowRecordSchema.parse(
          store.put('strategyResearchFollow', id, { followed }, revision),
        );
        return { followed: row.followed, revision: row.revision };
      },
      transaction: (work) => store.transaction(work),
      audit: (event) => store.append(event),
    },
    archiveHash,
  );
}
