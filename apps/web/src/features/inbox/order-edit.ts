import { UiInputError } from '../../shared/input-error.ts';
import { OrderFieldsSchema } from '../../../../../packages/contracts/src/api.ts';
import type { z } from 'zod';

export function parseOrderEdit(form: FormData): z.infer<typeof OrderFieldsSchema> {
  const fields: Record<string, string | number> = {};
  for (const key of [
    'accountId',
    'symbol',
    'assetClass',
    'side',
    'positionEffect',
    'limitPrice',
    'currency',
    'type',
    'timeInForce',
    'session',
    'expiration',
    'right',
    'strike',
  ]) {
    const value = String(form.get(key) ?? '').trim();
    if (value) fields[key] = key === 'symbol' ? value.toUpperCase() : value;
  }
  for (const key of ['quantity', 'conid', 'multiplier']) {
    const value = String(form.get(key) ?? '').trim();
    if (value) fields[key] = Number(value);
  }
  const result = OrderFieldsSchema.safeParse(fields);
  if (!result.success)
    throw new UiInputError('订单字段无效，请核对账户、数量、合约ID、价格格式和期权字段。');
  return result.data;
}
