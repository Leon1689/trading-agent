import { UiInputError } from './input-error.ts';
import type { JsonObject } from '../../../../packages/contracts/src/api.ts';

export function wheelCashReserves(form: FormData): JsonObject {
  const result: JsonObject = { settledOnlyConfirmed: form.get('settledOnlyConfirmed') === 'on' };
  if (form.get('deductedReservesComplete') !== 'on') return result;
  result.deductedReserves = String(form.get('deductedReserves') ?? '')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [obligationId, currency, amount, extra] = line.trim().split(/\s+/);
      if (
        !obligationId ||
        !currency ||
        !/^[A-Z]{3}$/.test(currency) ||
        !amount ||
        !/^\d+(?:\.\d{1,6})?$/.test(amount) ||
        extra
      )
        throw new UiInputError('已扣预留每行填写：已有义务唯一ID 币种 非负金额（最多六位小数）。');
      return { obligationId, currency, amount };
    });
  return result;
}
