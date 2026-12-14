import { parseWireJson } from '../../../../../packages/contracts/src/wire-json.ts';
import { UiInputError } from '../../shared/input-error.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TradingTaskInput } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { RuleBacktestDataSchema } from '../../../../../packages/contracts/src/strategy-rules.ts';

export function buildRuleBacktestInput(
  versionId: string,
  form: FormData,
  data: unknown,
): TradingTaskInput<'backtest_strategy'> {
  function required(key: string): string {
    const value = String(form.get(key) ?? '').trim();
    if (!value) throw new UiInputError('请明确 {field}，回测不代入默认条件。', { field: key });
    return value;
  }
  if (form.get('acknowledged') !== 'on')
    throw new UiInputError('请先核对上传数据、单位与来源声明。');
  const benchmark = required('benchmark').toUpperCase();
  const parsed = TASK_INPUT_SCHEMAS.backtest_strategy.safeParse({
    strategyVersionId: versionId,
    range: { from: required('from'), to: required('to') },
    capital: Number(required('capital')),
    costs: {
      costBps: Number(required('costBps')),
      annualRiskFreeRate: Number(required('annualRiskFreeRate')),
      periodsPerYear: Number(required('periodsPerYear')),
    },
    ...(benchmark === 'NONE' ? {} : { benchmark }),
    ruleData: validatedRuleData(data),
    saveRun: form.get('saveRun') === 'on',
  });
  if (!parsed.success) throw new UiInputError('请核对回测日期、资金、费用和基准的类型与范围。');
  return parsed.data;
}

export async function readRuleBacktestFile(file: File, signal: AbortSignal): Promise<unknown> {
  if (!file.size || file.size > 3 * 1024 * 1024 || !file.name.toLowerCase().endsWith('.json'))
    throw new UiInputError('请选择非空 UTF-8 JSON，最大3 MiB。');
  signal.throwIfAborted();
  const bytes = await file.arrayBuffer();
  signal.throwIfAborted();
  let data: unknown;
  try {
    data = parseWireJson(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new UiInputError('规则数据须为有效的 UTF-8 JSON；不会替换无法解析的字符。');
  }
  return validatedRuleData(data);
}

function validatedRuleData(data: unknown): ReturnType<typeof RuleBacktestDataSchema.parse> {
  const parsed = RuleBacktestDataSchema.safeParse(data);
  if (!parsed.success) throw new UiInputError('规则数据格式不完整，请核对日历、价格、事件和来源。');
  return parsed.data;
}
