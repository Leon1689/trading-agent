import { ReplacementPlanRequestSchema } from '../../../../../packages/contracts/src/orders.ts';
import { UiInputError } from '../../shared/input-error.ts';

/** Quantity is an explicit whole-unit total, including fills on the original order. */
export function replacementPlanInput(
  form: FormData,
  revision: number,
): ReturnType<typeof ReplacementPlanRequestSchema.parse> {
  const quantity = String(form.get('targetTotalQuantity') ?? '').trim();
  if (!/^[1-9][0-9]{0,6}$/.test(quantity))
    throw new UiInputError('目标总量须为1至1000000的整数数字，不使用小数、指数或分隔符。');
  const parsed = ReplacementPlanRequestSchema.safeParse({
    revision,
    targetTotalQuantity: Number(quantity),
    limitPrice: form.get('limitPrice'),
  });
  if (!parsed.success) throw new UiInputError('请填写1至1000000的目标总量和有效限价。');
  return parsed.data;
}
