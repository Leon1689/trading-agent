import { UiInputError } from '../../shared/input-error.ts';
import { z } from 'zod';
import { alertInputSchema } from '../../../../../packages/contracts/src/alerts.ts';
const text = (form: FormData, key: string): string => String(form.get(key) ?? '').trim();
function number(form: FormData, key: string): number {
  const raw = text(form, key);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))
    throw new UiInputError('请明确填写{field}的非负数值。', { field: key });
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new UiInputError('数值超出支持范围。');
  return value;
}
function common(form: FormData): {
  name: string;
  intervalMs: number;
  maxAgeMs: number;
  threshold: number;
  timezone: string;
  once: boolean;
} {
  return {
    name: text(form, 'name'),
    intervalMs: number(form, 'interval') * 60_000,
    maxAgeMs: number(form, 'maxAge') * 60_000,
    threshold: number(form, 'threshold'),
    timezone: text(form, 'timezone'),
    once: form.get('once') === 'on',
  };
}
export function stockAlertInput(form: FormData): z.infer<typeof alertInputSchema> {
  const symbol = text(form, 'symbol').toUpperCase();
  return alertInputSchema.parse({
    ...common(form),
    sourceOperation: 'market.quote',
    sourceArgs: { symbol },
    field: 'data.0.price',
    comparator: text(form, 'comparator'),
    stock: { symbol, currency: text(form, 'currency').toUpperCase(), quote: 'price' },
  });
}
export function newsAlertInput(form: FormData): z.infer<typeof alertInputSchema> {
  const symbol = text(form, 'symbol').toUpperCase();
  return alertInputSchema.parse({
    ...common(form),
    sourceOperation: 'market.news',
    sourceArgs: { symbol, limit: 100 },
    field: 'events.newCount',
    comparator: 'gte',
    event: {
      kind: 'NEWS',
      symbol,
      keyword: text(form, 'keyword') || null,
      since: text(form, 'since'),
      lookbackHours: number(form, 'lookback'),
    },
  });
}
