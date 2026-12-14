import {
  localAccountCreateSchema,
  localOrderInputSchema,
  localFillInputSchema,
} from '../../../../../packages/contracts/src/local-paper.ts';
import type { z } from 'zod';
import { UiInputError } from '../../shared/input-error.ts';

const text = (form: FormData, key: string): string => String(form.get(key) ?? '').trim();
function integer(form: FormData, key: string): number {
  const value = text(form, key);
  if (!/^\d{1,7}$/.test(value) || Number(value) < 1 || Number(value) > 1000000)
    throw new UiInputError(
      '模拟数量和乘数须为1至1000000的明确整数，不接受空值、小数或科学计数法。',
    );
  return Number(value);
}
function money(form: FormData, key: string): string {
  const value = text(form, key);
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value))
    throw new UiInputError(
      '模拟金额须为非负美元，整数部分最多10位、小数最多2位；零费用也须明确填写。',
    );
  return value;
}
export function localPaperAccountInput(form: FormData): z.infer<typeof localAccountCreateSchema> {
  const parsed = localAccountCreateSchema.safeParse({
    name: text(form, 'name'),
    currency: 'USD',
    initialCash: money(form, 'initialCash'),
  });
  if (!parsed.success) throw new UiInputError('请核对模拟账户名称和明确的初始现金。');
  return parsed.data;
}
export function localPaperOrderInput(
  form: FormData,
  accountId: string,
  asset: string,
): z.infer<typeof localOrderInputSchema> {
  if (!accountId) throw new UiInputError('请明确选择本地模拟账户。');
  const parsed = localOrderInputSchema.safeParse({
    accountId,
    symbol: text(form, 'symbol'),
    assetClass: asset,
    side: text(form, 'side'),
    positionEffect: text(form, 'positionEffect'),
    quantity: integer(form, 'quantity'),
    type: 'LIMIT',
    limitPrice: money(form, 'price'),
    currency: 'USD',
    timeInForce: text(form, 'tif'),
    session: 'REGULAR',
    estimatedFees: money(form, 'fees'),
    contract:
      asset === 'OPTION'
        ? {
            right: text(form, 'right'),
            underlying: text(form, 'underlying'),
            multiplier: integer(form, 'multiplier'),
            strike: money(form, 'strike'),
            expiration: text(form, 'expiration'),
            standardDeliverableVerified: form.get('verified') === 'on',
          }
        : null,
  });
  if (!parsed.success)
    throw new UiInputError('请核对模拟订单的证券、方向、开平仓、有效期、合约字段和交割确认。');
  return parsed.data;
}
export function localPaperFillInput(
  form: FormData,
  order: { id: string; revision: number },
  eventId: string,
): z.infer<typeof localFillInputSchema> {
  const parsed = localFillInputSchema.safeParse({
    id: order.id,
    revision: order.revision,
    quantity: integer(form, 'quantity'),
    price: money(form, 'price'),
    fee: money(form, 'fee'),
    eventId,
  });
  if (!parsed.success)
    throw new UiInputError('请核对模拟成交数量、金额和当前订单版本；不会自动重试成交。');
  return parsed.data;
}
