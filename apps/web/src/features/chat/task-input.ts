import { PredictionMarketKeySchema } from '../../../../../packages/contracts/src/prediction-rules.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { parseBacktestSeries } from './backtest-series-input.ts';
import type { JsonObject } from '../../../../../packages/contracts/src/api.ts';
import type { TradingTaskName } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { wheelDeltaInput } from './wheel-delta-input.ts';
import { buildWheelScenario } from './wheel-scenario.ts';

export type TaskFormKind =
  | 'research'
  | 'valuation'
  | 'wheel'
  | 'cc'
  | 'csp'
  | 'strategy'
  | 'backtest'
  | 'order'
  | 'prediction'
  | 'reconcile';
function text(form: FormData, key: string): string {
  return String(form.get(key) ?? '').trim();
}
function required(form: FormData, key: string): string {
  const value = text(form, key);
  if (!value) throw new UiInputError('请填写 {field}。', { field: key });
  return value;
}
function numeric(form: FormData, key: string, mandatory = false): number | undefined {
  const value = mandatory ? required(form, key) : text(form, key);
  if (!value) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new UiInputError('{field} 必须是有限数值。', { field: key });
  return number;
}
export function parseWeights(value: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const line of value.split(/[\n,]+/).filter((line) => line.trim())) {
    const parts = line.trim().split(/\s+/);
    const ticker = parts[0]?.toUpperCase();
    const weight = Number(parts[1]);
    if (
      parts.length !== 2 ||
      !ticker ||
      !/^[A-Z][A-Z0-9.-]{0,23}$/.test(ticker) ||
      !Number.isFinite(weight) ||
      weight <= 0 ||
      weight > 1 ||
      ticker in result
    ) {
      throw new UiInputError('权重每行填写“标的 小数权重”，标的不可重复，例如 AAPL 0.6。');
    }
    result[ticker] = weight;
  }
  if (!Object.keys(result).length) throw new UiInputError('请明确组合权重。');
  return result;
}
export function buildTaskInput(
  kind: TaskFormKind,
  form: FormData,
  save = false,
): { name: TradingTaskName; input: JsonObject } {
  if (kind === 'research') {
    const options: JsonObject = {};
    const statements = form.getAll('statement').map(String);
    if (statements.length || text(form, 'financialPeriod'))
      options.financialStatements = {
        statements,
        period: required(form, 'financialPeriod'),
        limit: numeric(form, 'financialLimit', true) ?? null,
      };
    for (const [prefix, field] of [
      ['history', 'history'],
      ['calendar', 'calendar'],
      ['news', 'period'],
    ]) {
      if (!prefix || !field) continue;
      const from = text(form, `${prefix}From`);
      const to = text(form, `${prefix}To`);
      if (from || to) {
        if (!from || !to || from > to) throw new UiInputError('请填写完整且有序的起止日期。');
        options[field] = { from, to };
      }
    }
    if (text(form, 'screen')) options.screen = { category: text(form, 'screen'), limit: 20 };
    if (text(form, 'analysts'))
      options.analysts = {
        kind: text(form, 'analysts'),
        period: text(form, 'financialPeriod') || 'quarter',
      };
    return {
      name: 'research_market',
      input: {
        question: required(form, 'question'),
        symbols: text(form, 'symbols')
          .split(/[\s,]+/)
          .filter(Boolean)
          .map((value) => value.toUpperCase()),
        ...options,
      },
    };
  }
  if (kind === 'valuation') {
    const valuation: JsonObject = {
      model: required(form, 'model'),
      right: required(form, 'right'),
    };
    for (const key of ['spot', 'strike', 'timeYears', 'rate', 'dividendYield'])
      valuation[key] = numeric(form, key, true) ?? null;
    if (text(form, 'valuationMode') === 'IV') {
      for (const key of ['targetPrice', 'minVol', 'maxVol', 'tolerance', 'maxIterations'])
        valuation[key] = numeric(form, key, true) ?? null;
    } else valuation.volatility = numeric(form, 'volatility', true) ?? null;
    if (valuation.model === 'CRR') valuation.steps = numeric(form, 'steps', true) ?? null;
    return {
      name: 'research_market',
      input: {
        question: '按已填写的参数计算期权理论价格和 Greeks，显示假设与单位。',
        calculation: { valuation },
      },
    };
  }
  if (kind === 'wheel' || kind === 'cc' || kind === 'csp') {
    const input: JsonObject = { symbol: required(form, 'symbol').toUpperCase() };
    for (const key of ['accountId', 'snapshotId'])
      if (text(form, key)) input[key] = text(form, key);
    const wheel = buildWheelScenario(form);
    if (wheel) input.wheel = wheel;
    if (kind === 'wheel') {
      const delta = wheelDeltaInput(form);
      if (delta) input.deltaScenario = delta;
    }
    if (kind === 'cc' && text(form, 'obligationId'))
      input.close = {
        obligationId: required(form, 'obligationId'),
        contracts: numeric(form, 'closeContracts', true) ?? null,
        multiplier: numeric(form, 'closeMultiplier', true) ?? null,
        buybackPrice: required(form, 'buybackPrice'),
        fees: required(form, 'closeFees'),
      };
    return {
      name: kind === 'cc' ? 'suggest_cc_roll' : kind === 'csp' ? 'suggest_csp' : 'assess_position',
      input,
    };
  }
  if (kind === 'strategy') {
    const answers: JsonObject = {};
    for (const key of [
      'name',
      'objective',
      'currency',
      'riskTolerance',
      'entryRule',
      'exitRule',
      'timezone',
      'schedule',
    ]) {
      if (text(form, key)) answers[key] = text(form, key);
    }
    for (const key of ['budget', 'horizonMonths', 'maxPositionWeight', 'pauseDrawdown']) {
      const value = numeric(form, key);
      if (value !== undefined) answers[key] = value;
    }
    if (text(form, 'weights')) answers.weights = parseWeights(text(form, 'weights'));
    if (text(form, 'excludedSymbols'))
      answers.excludedSymbols = [
        ...new Set(
          text(form, 'excludedSymbols')
            .toUpperCase()
            .split(/[\s,]+/),
        ),
      ];
    return {
      name: 'design_strategy',
      input: {
        intent: required(form, 'intent'),
        answers,
        previewOnly: !save,
        parameterSources: Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER'])),
      },
    };
  }
  if (kind === 'backtest') {
    const source = text(form, 'seriesSource');
    if (!['', 'PROVIDER', 'PASTE'].includes(source))
      throw new UiInputError('请选择已配置来源或明确粘贴序列。');
    const pasted = source === 'PASTE';
    if (pasted && form.get('seriesAcknowledged') !== 'on')
      throw new UiInputError('请先核对并明确声明复权数据口径。');
    return {
      name: 'backtest_strategy',
      input: {
        weights: parseWeights(required(form, 'weights')),
        range: { from: required(form, 'from'), to: required(form, 'to') },
        capital: numeric(form, 'capital', true) ?? null,
        costs: {
          costBps: numeric(form, 'costBps', true) ?? null,
          annualRiskFreeRate: numeric(form, 'annualRiskFreeRate', true) ?? null,
          periodsPerYear: numeric(form, 'periodsPerYear', true) ?? null,
        },
        rebalance: required(form, 'rebalance'),
        ...(text(form, 'benchmark') ? { benchmark: text(form, 'benchmark').toUpperCase() } : {}),
        saveRun: form.get('saveRun') === 'on',
        ...(pasted
          ? {
              series: parseBacktestSeries(required(form, 'seriesText')),
              seriesDeclaration: {
                source: required(form, 'seriesDescription'),
                currency: required(form, 'seriesCurrency').toUpperCase(),
                priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED',
              },
            }
          : {}),
      },
    };
  }
  if (kind === 'order') {
    const intent: JsonObject = {};
    for (const key of [
      'symbol',
      'assetClass',
      'side',
      'positionEffect',
      'limitPrice',
      'currency',
      'timeInForce',
      'session',
    ])
      intent[key] = required(form, key);
    intent.symbol = String(intent.symbol).toUpperCase();
    intent.type = 'LIMIT';
    intent.quantity = numeric(form, 'quantity', true) ?? null;
    if (text(form, 'conid')) intent.conid = numeric(form, 'conid', true) ?? null;
    if (intent.assetClass === 'OPTION') {
      for (const key of ['expiration', 'right', 'strike']) intent[key] = required(form, key);
      intent.multiplier = numeric(form, 'multiplier', true) ?? null;
    }
    return {
      name: 'draft_order',
      input: { accountId: required(form, 'accountId'), intent, prepare: true },
    };
  }
  if (kind === 'prediction') {
    const id = text(form, 'predictionMarketId');
    if (id) {
      const key = PredictionMarketKeySchema.safeParse({ platform: required(form, 'platform'), id });
      if (!key.success)
        throw new UiInputError(
          '请核对所选平台的市场 ID，Kalshi 使用市场代码，Polymarket 使用数字。',
        );
      return {
        name: 'research_prediction',
        input: {
          question: required(form, 'question'),
          platforms: [key.data.platform],
          detailsOnly: true,
          eventIds: [key.data],
        },
      };
    }
    const limit = form.has('limit') ? required(form, 'limit') : '10';
    if (!/^(?:[1-9]\d?|100)$/.test(limit)) throw new UiInputError('预测事件数量须为1至100的整数。');
    return {
      name: 'research_prediction',
      input: {
        question: required(form, 'question'),
        platforms: [required(form, 'platform')],
        limit: Number(limit),
      },
    };
  }
  return {
    name: 'reconcile_account',
    input: {
      accountId: required(form, 'accountId'),
      ...(text(form, 'snapshotId') ? { snapshotId: text(form, 'snapshotId') } : {}),
      bindings: [],
    },
  };
}
