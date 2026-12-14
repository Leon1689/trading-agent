import type { TradingTaskInput } from '../../../contracts/src/trading-tasks.ts';
import type {
  TaskDocument,
  TaskStrategyVersion,
  TradingTaskDependencies,
} from '../../../domain/src/trading-task-ports.ts';
import { CompiledRuleSchema, RulePlanDraftSchema } from '../../../contracts/src/strategy-rules.ts';
import { compileStrategyRule } from '../../../domain/src/strategy-rules.ts';
import { backtestRules } from '../../../domain/src/rule-backtest.ts';
import {
  TradingTaskError,
  isDocument,
  records,
  toJson,
  safeDocument,
  missing,
  requireScope,
  providerView,
  observe,
  checkpoint,
  decimal,
  canonical,
} from './common.ts';
import type { TaskState, TaskHandler } from './common.ts';

export function createBacktestTask(
  dependencies: Pick<
    TradingTaskDependencies,
    'strategies' | 'calculations' | 'market' | 'backtests' | 'now'
  >,
): { backtestStrategy: TaskHandler<'backtest_strategy'> } {
  async function backtestStrategy(
    input: TradingTaskInput<'backtest_strategy'>,
    state: TaskState,
  ): Promise<TaskDocument> {
    if (input.saveRun) requireScope(state, 'researchWrite');
    if (input.saveRun) requireScope(state, 'portfolio');
    if (input.seriesDeclaration && !input.series)
      throw new TradingTaskError(
        'HISTORY_SOURCE_CONFLICT',
        '自有序列声明只能和明确提供的序列一起使用。',
      );
    let version: TaskStrategyVersion | null = null;
    if (input.strategyVersionId) {
      requireScope(state, 'portfolio');
      if (dependencies.strategies)
        version = await dependencies.strategies.getVersion(input.strategyVersionId, state.context);
      if (!version) throw new TradingTaskError('STRATEGY_NOT_FOUND', '指定策略版本不存在。', 404);
      if (version.id !== input.strategyVersionId)
        throw new TradingTaskError(
          'VERSION_REQUIRED',
          '回测必须绑定精确版本ID，不能用策略头替代。',
          409,
        );
      for (const scope of version.requiredScopes) requireScope(state, scope);
    }
    if (input.ruleData || version?.fields.rulePlan)
      return backtestRuleStrategy(input, version, state);
    const allocation =
      input.weights ?? (isDocument(version?.fields.weights) ? version.fields.weights : undefined);
    const capital =
      input.capital ??
      (typeof version?.fields.budget === 'number' ? version.fields.budget : undefined);
    const requested = safeDocument({
      range: input.range ?? null,
      capital: capital ?? null,
      weights: allocation ?? null,
      costs: input.costs ?? null,
      rebalance: input.rebalance ?? null,
      benchmark: input.benchmark ?? null,
      seriesDeclaration: input.seriesDeclaration ?? null,
    });
    const data: TaskDocument = {
      requested,
      strategyVersionId: input.strategyVersionId ?? null,
      result: null,
      executed: false,
      dataAuthority: input.series ? 'USER_SUPPLIED_SERIES' : 'PROVIDER_HISTORY',
      runId: null,
      runSaved: false,
    };
    for (const [field, value] of Object.entries({
      weights: allocation,
      capital,
      range: input.range,
      costs: input.costs,
      rebalance: input.rebalance,
    })) {
      if (value === undefined)
        missing(state, `backtest.${field}`, '回测口径必须明确，不替换成默认值。');
    }
    if (!allocation || capital === undefined || !input.range || !input.costs || !input.rebalance) {
      state.status = 'NEEDS_INPUT';
      return data;
    }
    if (
      version &&
      (version.status !== 'READY' ||
        Object.keys(version.fields).some(
          (k) =>
            !['compiledRule', 'researchOrigin'].includes(k) &&
            version.parameterSources[k] !== 'USER',
        ))
    ) {
      missing(state, 'backtest.acceptance', '请先补齐并本人接受该固定版本的全部参数。');
      state.status = 'BLOCKED';
      return data;
    }
    if (version && (version.fields.entryRule || version.fields.exitRule)) {
      missing(
        state,
        'backtest.ruleEngine',
        '当前回测计算器仅验证权重再平衡，不能冒称已执行任意事件/技术入出场规则。',
      );
      state.status = 'BLOCKED';
      return data;
    }
    if (!dependencies.calculations) {
      missing(state, 'calculation', '回测计算服务不可用。');
      state.status = 'BLOCKED';
      return data;
    }
    const series: TaskDocument = {};
    const symbols = [
      ...new Set([...Object.keys(allocation), ...(input.benchmark ? [input.benchmark] : [])]),
    ];
    if (symbols.length > 30 || !symbols.length)
      throw new TradingTaskError('INVALID_WEIGHTS', '回测需要1到30个标的。');
    if (input.series) {
      state.warnings.push('上传序列的复权和来源未独立验证；结果只对应此显式输入。');
      for (const ticker of symbols) {
        const points = input.series[ticker];
        if (!points) {
          missing(state, `series.${ticker}`, '缺少该标的序列。');
          continue;
        }
        series[ticker] = points.filter(
          (point) => point.date >= input.range!.from && point.date <= input.range!.to,
        );
      }
    } else {
      requireScope(state, 'market');
      if (!dependencies.market) {
        missing(state, 'market.history', '历史行情源未配置。');
        state.status = 'BLOCKED';
        return data;
      }
      for (const ticker of symbols) {
        const value = await observe(state, `history.${ticker}`, () =>
          dependencies.market!.history({ symbol: ticker, ...input.range! }, state.context),
        );
        if (!value) continue;
        providerView(`history.${ticker}`, value, state);
        if (
          value.mode === 'synthetic' ||
          value.complete !== true ||
          value.priceBasis !== 'split_and_dividend_adjusted_eod'
        ) {
          missing(
            state,
            `history.${ticker}`,
            '实际、完整及复权口径未确认，不能执行声称真实行情的回测。',
          );
          continue;
        }
        const points = records(value.data);
        if (
          points.some(
            (row) =>
              typeof row.date !== 'string' ||
              !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
              decimal(row.adjustedClose) === null ||
              Number(row.adjustedClose) <= 0,
          )
        ) {
          missing(state, `history.${ticker}`, '历史价格或日期格式无效，不能按零值替代。');
          continue;
        }
        series[ticker] = points
          .filter(
            (row) => String(row.date) >= input.range!.from && String(row.date) <= input.range!.to,
          )
          .map((row) => ({ date: row.date ?? null, adjustedClose: Number(row.adjustedClose) }));
      }
    }
    if (symbols.some((ticker) => !Array.isArray(series[ticker]) || series[ticker].length < 2)) {
      state.status = 'BLOCKED';
      return data;
    }
    const exactInput = safeDocument({
      initialCapital: capital,
      weights: allocation,
      series,
      seriesKind: 'ADJUSTED_TOTAL_RETURN',
      dataFrequency: 'DAILY',
      rebalance: input.rebalance,
      ...input.costs,
      benchmarkSymbol: input.benchmark,
    });
    const result = dependencies.calculations.backtest(exactInput);
    data.result = safeDocument(result);
    data.executed = true;
    if (input.saveRun) {
      if (!dependencies.backtests)
        missing(state, 'backtest.saveRun', '回测归档仓储未配置；计算结果尚未保存。');
      else {
        const requiredScopes = [
          ...new Set([
            'portfolio',
            ...(version?.requiredScopes ?? []),
            ...state.context.allowedScopes.filter((scope) =>
              [
                'broker',
                'ledger',
                'files',
                'trade',
                'localRead',
                'localWrite',
                'shell',
                'resources',
              ].includes(scope),
            ),
          ]),
        ];
        const saved = await observe(state, 'backtest.saveRun', () =>
          dependencies.backtests!.saveRun(
            {
              strategyVersionId: version?.id ?? null,
              input: { ...exactInput, requested },
              output: safeDocument(result),
              sources: [...state.sources],
              dataAuthority: input.series ? 'USER_SUPPLIED_SERIES' : 'PROVIDER_HISTORY',
              requiredScopes,
            },
            state.context,
          ),
        );
        if (saved) {
          data.runId = saved.id;
          data.runSaved = true;
          state.effects.push('SAVED_BACKTEST');
        }
      }
    }
    return data;
  }

  async function backtestRuleStrategy(
    input: TradingTaskInput<'backtest_strategy'>,
    version: TaskStrategyVersion | null,
    state: TaskState,
  ): Promise<TaskDocument> {
    const capital =
      input.capital ??
      (typeof version?.fields.budget === 'number' ? version.fields.budget : undefined);
    const requested = safeDocument({
      range: input.range ?? null,
      capital: capital ?? null,
      costs: input.costs ?? null,
      benchmark: input.benchmark ?? null,
      strategyVersionId: version?.id ?? null,
    });
    const data: TaskDocument = {
      requested,
      strategyVersionId: version?.id ?? null,
      result: null,
      executed: false,
      dataAuthority: 'USER_SUPPLIED_RULE_DATA',
      runId: null,
      runSaved: false,
    };
    if (input.weights || input.series || input.rebalance)
      throw new TradingTaskError(
        'RULE_ALLOCATION_CONFLICT',
        '规则回测不能混入权重再平衡参数；不会静默忽略任何输入。',
      );
    for (const [field, value] of Object.entries({
      strategyVersionId: version?.id,
      compiledRule: version?.fields.compiledRule,
      ruleData: input.ruleData,
      capital,
      range: input.range,
      costs: input.costs,
    })) {
      if (value === undefined || value === null)
        missing(
          state,
          `backtest.${field}`,
          '规则回测需要已接受的精确策略版本及完整OHLC、日历/事件输入；缺少数据不会用默认序列替代。',
        );
    }
    if (
      !version ||
      !version.fields.compiledRule ||
      !input.ruleData ||
      capital === undefined ||
      !input.range ||
      !input.costs
    ) {
      state.status = 'NEEDS_INPUT';
      return data;
    }
    if (version.status !== 'READY' || version.parameterSources.rulePlan !== 'USER')
      throw new TradingTaskError('RULE_NOT_ACCEPTED', '策略仍有缺失或未接受参数，不能执行回测。');
    if (Date.parse(input.ruleData.asOf) > dependencies.now())
      throw new TradingTaskError('FUTURE_DATA_TIMESTAMP', '输入数据截至时间不能在当前时间之后。');
    const rule = CompiledRuleSchema.parse(version.fields.compiledRule);
    if (typeof version.fields.currency !== 'string')
      throw new TradingTaskError('CURRENCY_REQUIRED', '策略资金币种未确认。');
    const freshCompilation = compileStrategyRule(
      RulePlanDraftSchema.parse(version.fields.rulePlan),
      true,
      typeof version.fields.budget === 'number' ? version.fields.budget : undefined,
      typeof version.fields.maxPositionWeight === 'number'
        ? version.fields.maxPositionWeight
        : undefined,
    );
    if (
      !freshCompilation.rule ||
      canonical(toJson(freshCompilation.rule)) !== canonical(toJson(rule))
    )
      throw new TradingTaskError(
        'RULE_VERSION_MISMATCH',
        '已保存编译规则与策略参数不一致，拒绝替换历史版本。',
      );
    checkpoint(state.context);
    const result = safeDocument(
      backtestRules(
        {
          rule,
          data: input.ruleData,
          range: input.range,
          capital,
          currency: version.fields.currency,
          ...input.costs,
          benchmark: input.benchmark,
        },
        () => checkpoint(state.context),
      ),
    );
    data.result = result;
    data.executed = true;
    state.sources.push({
      label: 'ruleBacktest.dataset',
      source: input.ruleData.source,
      asOf: input.ruleData.asOf,
    });
    state.warnings.push(
      '本次是显式输入数据的规则历史回放；事件验证标签、日历完整性及复权口径是输入声明，尚未独立验证真实供应商。没有创建订单或启动策略监控。',
    );
    if (input.saveRun) {
      if (!dependencies.backtests)
        missing(state, 'backtest.saveRun', '回测归档仓储未配置；结果尚未保存。');
      else {
        const series = Object.fromEntries(
          Object.entries(input.ruleData.bars).map(([symbol, rows]) => [
            symbol,
            rows.map((row) => ({ date: row.date, adjustedClose: row.close })),
          ]),
        );
        const requiredScopes = [
          ...new Set([
            'portfolio',
            ...version.requiredScopes,
            ...state.context.allowedScopes.filter((scope) =>
              [
                'broker',
                'ledger',
                'files',
                'trade',
                'localRead',
                'localWrite',
                'shell',
                'resources',
              ].includes(scope),
            ),
          ]),
        ];
        const saved = await observe(state, 'backtest.saveRun', () =>
          dependencies.backtests!.saveRun(
            {
              strategyVersionId: version.id,
              input: safeDocument({
                initialCapital: capital,
                currency: version.fields.currency,
                requested,
                rule,
                ruleData: input.ruleData,
                series,
              }),
              output: result,
              sources: [...state.sources],
              dataAuthority: 'USER_SUPPLIED_RULE_DATA',
              requiredScopes,
            },
            state.context,
          ),
        );
        if (saved) {
          data.runId = saved.id;
          data.runSaved = true;
          state.effects.push('SAVED_BACKTEST');
        }
      }
    }
    return data;
  }
  return { backtestStrategy };
}
