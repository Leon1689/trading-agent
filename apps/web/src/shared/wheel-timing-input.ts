import { UiInputError } from './input-error.ts';
import { z } from 'zod';
import type { JsonObject } from '../../../../packages/contracts/src/api.ts';

/** The server owns the evaluation clock; omission never supplies a timestamp or policy. */
export function wheelTimingInput(form: FormData): JsonObject {
  const asOf = String(form.get('wheelAsOf') ?? '').trim();
  const minutes = String(form.get('wheelMaxAgeMinutes') ?? '').trim();
  const result: JsonObject = {};
  if (asOf) {
    if (!z.iso.datetime({ offset: true }).safeParse(asOf).success)
      throw new UiInputError('数据时点须为带时区的 ISO 时间，例如 2026-12-09T09:30:00+08:00。');
    result.asOf = asOf;
  }
  if (minutes) {
    const maxAgeMs = Number(minutes) * 60_000;
    if (!/^\d+(?:\.\d+)?$/.test(minutes) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0)
      throw new UiInputError('有效期须为明确的正分钟数，且能精确表示为整数毫秒。');
    result.maxAgeMs = maxAgeMs;
  }
  return result;
}
