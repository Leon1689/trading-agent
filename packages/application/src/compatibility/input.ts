import {
  CompatibilityIdSchema,
  CompatibilityObjectSchema,
} from '../../../contracts/src/compatibility.ts';
import { TradingError } from '../../../domain/src/trading-error.ts';
import type { CompatibilityInput } from '../../../domain/src/compatibility.ts';
export function inputId(input: CompatibilityInput, key = 'id'): string {
  const result = CompatibilityIdSchema.safeParse(input[key]);
  if (!result.success) throw new TradingError('INVALID_INPUT', `缺少有效的${key}。`);
  return result.data;
}
export function resultObject(value: unknown): Record<string, unknown> {
  const result = CompatibilityObjectSchema.safeParse(value);
  if (!result.success) throw new TradingError('INVALID_RESULT', '兼容接口返回的对象无效。', 500);
  return result.data;
}
