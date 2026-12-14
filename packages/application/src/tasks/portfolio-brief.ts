import { checkComparisonSelection, prepareComparison } from './account-comparison.ts';
import { repeatedCustody } from '../../../domain/src/account-comparison.ts';
import { inconsistentRowTime } from '../../../domain/src/value-account.ts';
import { accountWheelBrief } from '../wheel-account-brief.ts';
import { PortfolioSnapshotDataSchema } from '../../../contracts/src/portfolio-snapshot.ts';
import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import {
  TradingTaskError,
  isDocument,
  text,
  missing,
  providerView,
  observe,
  decimal,
  format,
  requireScope,
  safeDocument,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';
import type { TaskAccountReader } from './account-reader.ts';
import {
  assessSnapshotConsolidation,
  snapshotEnvironment,
  snapshotInstant,
} from '../../../domain/src/snapshot-consolidation.ts';
import type { TaskAccountSnapshot } from '../../../domain/src/trading-task-ports.ts';

export function createPortfolioBriefTask(
  dependencies: Pick<TradingTaskDependencies, 'market' | 'ledger' | 'now'>,
  reader: Pick<TaskAccountReader, 'snapshot'>,
): { preparePortfolioBrief: TaskHandler<'prepare_portfolio_brief'> } {
  const { snapshot } = reader;
  async function preparePortfolioBrief(
    input: TradingTaskInput<'prepare_portfolio_brief'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    checkComparisonSelection(input, state);
    if (input.includeWheel) requireScope(state, 'ledger');
    const ledger =
      input.includeWheel && dependencies.ledger
        ? await observe(state, 'wheel.ledger', () => dependencies.ledger!.read(state.context))
        : null;
    if (input.includeWheel && !ledger) missing(state, 'wheel.ledger', '个人账本未配置或不可用。');
    const accounts: TaskDocument[] = [];
    const news: TaskDocument[] = [];
    const currencies = new Map<
      string,
      { cash: bigint; value: bigint; complete: boolean; positions: Map<string, bigint> }
    >();
    const symbols = new Set<string>();
    const snapshots: TaskAccountSnapshot[] = [];
    let accountSetComplete = true;
    if (
      Object.keys(input.snapshots ?? {}).some((accountId) => !input.accountIds.includes(accountId))
    ) {
      throw new TradingTaskError('ACCOUNT_MISMATCH', '快照映射包含未选择的账户。');
    }
    for (const accountId of [...new Set(input.accountIds)]) {
      const value = await snapshot(accountId, input.snapshots?.[accountId], state);
      if (!value) {
        accountSetComplete = false;
        continue;
      }
      const snapshotTime = snapshotInstant(value.asOf);
      if (input.asOf && (snapshotTime === null || snapshotTime > Date.parse(input.asOf))) {
        missing(
          state,
          `account:${accountId}.asOf`,
          '未取得请求时点或之前的快照；不会用未来快照替代。',
        );
        accountSetComplete = false;
        continue;
      }
      const parsed = PortfolioSnapshotDataSchema.safeParse(safeDocument(value.data));
      if (!parsed.success)
        throw new TradingTaskError(
          'PORTFOLIO_SNAPSHOT_INVALID',
          '固定快照含无效持仓、现金、币种或金额记录；未过滤问题行或按零汇总，请保留来源并核对。',
          502,
        );
      const positions = parsed.data.positions;
      snapshots.push(value);
      const cash = parsed.data.cash ?? [];
      const seen = new Set<string>();
      for (const row of positions) {
        const identity = text(row.instrumentId);
        if (!identity || seen.has(identity))
          throw new TradingTaskError('DUPLICATE_POSITION', '快照合约身份缺失或重复，不能汇总。');
        seen.add(identity);
        const code = text(row.currency) ?? 'UNKNOWN';
        if (code === 'UNKNOWN') {
          accountSetComplete = false;
          missing(state, `position:${identity}.currency`, '持仓币种未知，不能汇总。');
        }
        const bucket = currencies.get(code) ?? {
          cash: 0n,
          value: 0n,
          complete: true,
          positions: new Map<string, bigint>(),
        };
        const amount = decimal(row.marketValue);
        if (amount === null) {
          bucket.complete = false;
          missing(state, `position:${identity}.marketValue`, '持仓市值未知。');
        } else {
          bucket.value += amount;
          const positionKey = text(row.symbol) ?? identity;
          bucket.positions.set(
            positionKey,
            (bucket.positions.get(positionKey) ?? 0n) + (amount < 0n ? -amount : amount),
          );
        }
        currencies.set(code, bucket);
        if (typeof row.symbol === 'string' && ['STK', 'STOCK'].includes(String(row.assetClass)))
          symbols.add(row.symbol);
      }
      const cashCurrencies = new Set<string>();
      for (const row of cash) {
        const code = text(row.currency) ?? 'UNKNOWN';
        if (code === 'UNKNOWN') {
          accountSetComplete = false;
          missing(state, `account:${accountId}.cash.currency`, '现金币种未知，不能汇总。');
        }
        if (cashCurrencies.has(code))
          throw new TradingTaskError('DUPLICATE_CASH', '同一账户币种现金重复，不能相加。');
        cashCurrencies.add(code);
        const bucket = currencies.get(code) ?? {
          cash: 0n,
          value: 0n,
          complete: true,
          positions: new Map<string, bigint>(),
        };
        const amount = decimal(row.cash);
        if (amount === null) {
          bucket.complete = false;
          missing(state, `account:${accountId}.cash.${code}`, '现金金额未知。');
        } else bucket.cash += amount;
        currencies.set(code, bucket);
      }
      if (
        !value.asOf ||
        !cash.length ||
        !isDocument(value.data.coverage) ||
        value.data.coverage.positionsComplete !== true ||
        value.data.coverage.cashComplete === false ||
        value.data.coverage.accountAtomic === false ||
        inconsistentRowTime(value.data, snapshotTime) ||
        [...positions, ...cash].some((row) => inconsistentRowTime(row, snapshotTime)) ||
        positions.some(
          (row) => typeof row.currency !== 'string' || !cashCurrencies.has(row.currency),
        )
      ) {
        accountSetComplete = false;
        missing(
          state,
          `account:${accountId}.coverage`,
          '账户时点、现金或持仓完整性未确认；缺失现金不按零处理。',
        );
      }
      accounts.push({
        accountId,
        snapshotId: value.id,
        asOf: value.asOf,
        receivedAt: value.receivedAt,
        source: value.source,
        environment: snapshotEnvironment(value),
        positions,
        cash,
        mode: value.mode ?? 'UNKNOWN',
      });
    }
    const consolidation = assessSnapshotConsolidation(snapshots);
    if (repeatedCustody(snapshots)) {
      consolidation.compatible = false;
      consolidation.reasons.push('DUPLICATE_CUSTODY');
    }
    const comparison = await prepareComparison(input, state, reader, snapshots, dependencies.now);
    if (comparison?.current.issues.some((issue) => issue !== 'FX')) accountSetComplete = false;
    if (!consolidation.compatible) {
      accountSetComplete = false;
      for (const reason of consolidation.reasons)
        missing(
          state,
          `consolidation.${reason}`,
          '账户快照来源、环境、完整性或时点不兼容；仅保留分户明细，不合计。',
        );
    }
    if (input.includeNews) {
      if (!state.context.allowedScopes.includes('market'))
        missing(state, 'market', '没有行情权限，只返回账户简报，不读取新闻。');
      else if (!dependencies.market) missing(state, 'market.news', '新闻源未配置。');
      else
        for (const ticker of [...symbols].slice(0, 8)) {
          const result = await observe(state, `news.${ticker}`, () =>
            dependencies.market!.news({ symbol: ticker, limit: 5 }, state.context),
          );
          if (result)
            news.push({ symbol: ticker, result: providerView(`news.${ticker}`, result, state) });
        }
      if (symbols.size > 8)
        state.warnings.push('本次新闻覆盖最多8个持仓标的，其余仍在账户明细中。');
    }
    state.warnings.push(
      comparison
        ? '汇率和手工映射仅用于本次固定快照分析。已报现金加持仓的变化包含资金流及汇率影响，不能视作投资收益。'
        : '不提供未经核验FX换算的跨币种总额；券商成本不等于个人Wheel成本。',
    );
    const wheel = input.includeWheel
      ? snapshots.map((value) => {
          const brief = accountWheelBrief(value, ledger, dependencies.now(), state);
          for (const reason of brief.missing) missing(state, `wheel:${value.accountId}`, reason);
          for (const row of brief.holdings) {
            for (const reason of row.missing)
              missing(state, `wheel:${value.accountId}:${row.symbol}`, reason);
            if (
              value.data.orders !== undefined &&
              (row.collateral?.sharesIssue || row.collateral?.cashIssue)
            ) {
              missing(
                state,
                `wheel:${value.accountId}:${row.symbol}:collateral`,
                '固定快照中的股份或现金占用尚未核实。',
              );
            }
          }
          return brief;
        })
      : undefined;
    if (input.includeWheel)
      state.sources.push({
        label: '个人账本版本 ' + (ledger?.revision ?? '未知'),
        source: '已确认账户映射的个人账本',
        asOf: null,
      });
    return {
      requestedAsOf: input.asOf ?? null,
      accounts,
      currencies: [...currencies].map(([code, bucket]) => {
        const complete = accountSetComplete && bucket.complete && /^[A-Z]{3}$/.test(code);
        const gross = [...bucket.positions.values()].reduce((sum, amount) => sum + amount, 0n);
        return {
          currency: code,
          complete,
          reportedCash: complete ? format(bucket.cash) : null,
          netPositionValue: complete ? format(bucket.value) : null,
          netAssetValue: complete ? format(bucket.cash + bucket.value) : null,
          grossPositionValue: complete ? format(gross) : null,
          concentration: [...bucket.positions].map(([symbol, amount]) => ({
            symbol,
            grossValue: format(amount),
            weightOfGrossPositions: complete && gross > 0n ? Number(amount) / Number(gross) : null,
          })),
        };
      }),
      news,
      ...(wheel ? { wheel: wheel.map(safeDocument) } : {}),
      consolidation,
      ...(comparison ? { comparison: safeDocument(comparison) } : {}),
      crossCurrencyTotal: null,
    };
  }
  return { preparePortfolioBrief };
}
