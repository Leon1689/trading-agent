import { UiInputError } from '../../shared/input-error.ts';
import { StrategyVersionSchema } from '../../../../../packages/contracts/src/trading-library.ts';
import { TASK_INPUT_SCHEMAS } from '../../../../../packages/contracts/src/trading-tasks.ts';
import type { TradingTaskInput } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { buildRuleStrategyInput } from './rule-strategy-input.ts';
import { buildTaskInput } from './task-input.ts';
import { document } from '../../shared/models.ts';
import { STRATEGY_TEMPLATES } from '../../../../../packages/contracts/src/strategy-rules.ts';

export function revisionValues(value: unknown): Record<string, string> {
  const version = StrategyVersionSchema.parse(value);
  const fields = version.fields;
  const plan = document(fields.rulePlan);
  const values: Record<string, string> = {};
  for (const source of [
    fields,
    plan,
    document(plan.schedule),
    document(plan.risk),
    document(plan.short),
  ]) {
    for (const [key, item] of Object.entries(source)) {
      if (item === null) values[key] = 'NONE';
      else if (typeof item === 'string' || typeof item === 'number') values[key] = String(item);
    }
  }
  if (Array.isArray(plan.dropFractions)) values.dropFractions = plan.dropFractions.join(',');
  if (Array.isArray(fields.excludedSymbols))
    values.excludedSymbols = fields.excludedSymbols.join(',');
  if (fields.weights)
    values.weights = Object.entries(document(fields.weights))
      .map(([symbol, weight]) => `${symbol} ${weight}`)
      .join('\n');
  // Intent is not persisted in older versions. Ask for a new explanation instead of guessing it.
  values.intent = '';
  return values;
}

export function buildRevisionInput(
  value: unknown,
  form: FormData,
): TradingTaskInput<'design_strategy'> {
  const version = StrategyVersionSchema.parse(value);
  if (version.archivedAt) throw new UiInputError('已归档策略只供历史查看。');
  if (version.isLatest !== true) throw new UiInputError('请先读取最新策略版本再修订。');
  if (form.get('accepted') !== 'on') throw new UiInputError('请逐项核对并接受本次修订参数。');
  const plan = document(version.fields.rulePlan);
  const template = STRATEGY_TEMPLATES.find((item) => item.id === plan.templateId);
  if (version.fields.rulePlan && !template)
    throw new UiInputError('此历史规则缺少可识别模板，请保留原版本。');
  const raw =
    version.fields.rulePlan && template
      ? buildRuleStrategyInput(form, template.id, false)
      : buildTaskInput('strategy', form).input;
  const parsedInput = TASK_INPUT_SCHEMAS.design_strategy.safeParse(raw);
  if (!parsedInput.success) throw new UiInputError('请核对本次修订参数的类型、范围与格式。');
  const input = parsedInput.data;
  // Empty exclusions mean explicitly clearing the list. Other empty optional fields remain inherited.
  if (!version.fields.rulePlan) {
    input.answers.excludedSymbols ??= [];
    input.parameterSources = { ...input.parameterSources, excludedSymbols: 'USER' };
  }
  return { ...input, strategyId: version.id, expectedVersion: version.version, previewOnly: true };
}

export type RevisionDifference = { field: string; before: string; after: string };
export function revisionDifferences(
  before: unknown,
  after: unknown,
  missingLabel = '未填写',
): RevisionDifference[] {
  const rows: RevisionDifference[] = [];
  function visit(left: unknown, right: unknown, path: string): void {
    if (JSON.stringify(left) === JSON.stringify(right)) return;
    if (
      left &&
      right &&
      typeof left === 'object' &&
      typeof right === 'object' &&
      !Array.isArray(left) &&
      !Array.isArray(right)
    ) {
      const a = document(left);
      const b = document(right);
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (key !== 'compiledRule') visit(a[key], b[key], path ? `${path}.${key}` : key);
      }
    } else
      rows.push({
        field: path,
        before: left === undefined ? missingLabel : JSON.stringify(left),
        after: right === undefined ? missingLabel : JSON.stringify(right),
      });
  }
  visit(before, after, '');
  return rows;
}
