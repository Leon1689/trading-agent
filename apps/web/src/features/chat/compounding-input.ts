import { UiInputError } from '../../shared/input-error.ts';
import type { MessageKey } from '../../shared/messages.ts';
import { CompoundingInputSchema } from '../../../../../packages/contracts/src/compounding.ts';
import type { JsonObject } from '../../../../../packages/contracts/src/api.ts';

/** The new UI requires all assumptions; optional defaults exist only for old task callers. */
export function buildCompoundingInput(form: FormData): JsonObject {
  const input: Record<string, unknown> = {};
  const missing: Record<string, MessageKey> = {
    principal: '请明确填写本金，零值也需要填写。',
    annualRate: '请明确填写年利率，零值也需要填写。',
    years: '请明确填写期限，零值也需要填写。',
    annualContribution: '请明确填写每年追加，零值也需要填写。',
    currency: '请明确填写币种，零值也需要填写。',
    contributionTiming: '请明确填写追加时点，零值也需要填写。',
    priorResult: '请明确填写前次结果，零值也需要填写。',
  };
  for (const key of [
    'principal',
    'annualRate',
    'years',
    'annualContribution',
    'currency',
    'contributionTiming',
    'priorResult',
  ]) {
    const text = String(form.get(key) ?? '').trim();
    if (!text) {
      if (key === 'priorResult') continue;
      throw new UiInputError(missing[key] ?? '请完整填写复利条件。');
    }
    if (
      key !== 'currency' &&
      key !== 'contributionTiming' &&
      !(key === 'years' ? /^\d{1,3}$/ : /^-?(?:\d+(?:\.\d*)?|\.\d+)$/).test(text)
    )
      throw new UiInputError(
        '金额和利率请用明确十进制数字，期限请用0至100的整年；不接受指数、十六进制或分隔符。',
      );
    input[key] =
      key === 'currency' ? text.toUpperCase() : key === 'contributionTiming' ? text : Number(text);
  }
  const parsed = CompoundingInputSchema.safeParse(input);
  if (!parsed.success)
    throw new UiInputError(
      '请核对币种、有限金额、年利率（小数且不低于−1）、0至100整年期限和追加时点。',
    );
  return {
    question: '按明确本金、利率与现金流重新计算复利，并核对提供的前次结果；展示公式和单位。',
    calculation: { compounding: parsed.data },
  };
}
