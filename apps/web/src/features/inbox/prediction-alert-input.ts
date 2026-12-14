import { publicAlertInput } from './public-alert-input.ts';
import type { Translate } from '../../shared/i18n.tsx';
import { UiInputError } from '../../shared/input-error.ts';
import { z } from 'zod';
import { alertInputSchema } from '../../../../../packages/contracts/src/alerts.ts';

const contextSchema = z.object({
  id: z.string().min(1).max(200),
  platform: z.enum(['kalshi', 'polymarket']),
  title: z.string().nullable().optional(),
  outcomes: z
    .array(z.object({ label: z.string().min(1).max(2000) }))
    .min(1)
    .max(10000),
});
export function predictionAlertContext(value: unknown): {
  id: string;
  platform: 'kalshi' | 'polymarket';
  outcomes: { label: string }[];
  title?: string | null | undefined;
} | null {
  const parsed = contextSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
type Context = z.infer<typeof contextSchema>;
function required(form: FormData, key: string): string {
  const value = String(form.get(key) ?? '').trim();
  if (!value) throw new UiInputError('请明确填写{field}。', { field: key });
  return value;
}
function number(form: FormData, key: string): number {
  const raw = required(form, key);
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw))
    throw new UiInputError('请明确填写{field}的非负数值。', { field: key });
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new UiInputError('{field}必须是有限数值。', { field: key });
  return value;
}
export function buildPredictionAlertInput(
  context: Context,
  form: FormData,
): ReturnType<typeof alertInputSchema.parse> {
  const outcomeIndex = number(form, 'outcome');
  const outcome = context.outcomes[outcomeIndex];
  if (!Number.isInteger(outcomeIndex) || !outcome)
    throw new UiInputError('请选择此事件的明确结果。');
  const quote = required(form, 'quote');
  if (context.platform === 'polymarket' && (quote === 'bookBid' || quote === 'bookAsk'))
    return publicAlertInput(form, {
      id: context.id,
      outcomeIndex,
      label: outcome.label,
      side: quote === 'bookBid' ? 'bid' : 'ask',
    });
  return alertInputSchema.parse({
    name: required(form, 'name'),
    sourceOperation: 'predict.detail',
    sourceArgs: { platform: context.platform, id: context.id },
    field: `data.0.outcomes.${outcomeIndex}.${quote}`,
    comparator: required(form, 'comparator'),
    threshold: number(form, 'threshold'),
    intervalMs: number(form, 'interval') * 60000,
    maxAgeMs: number(form, 'maxAge') * 60000,
    once: form.get('once') === 'on',
    timezone: required(form, 'timezone'),
    prediction: {
      platform: context.platform,
      marketId: context.id,
      outcomeIndex,
      outcomeLabel: outcome.label,
      quote,
    },
  });
}

export function alertLocalTime(
  value: unknown,
  timezone: unknown,
  locale = 'zh-CN',
  t?: Translate,
): string {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))
    return t ? t('未知') : '未知';
  if (typeof timezone !== 'string' || !timezone)
    return t ? t('{value}（显示时区未配置）', { value }) : `${value}（显示时区未配置）`;
  try {
    return `${new Intl.DateTimeFormat(locale, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'long' }).format(new Date(value))} · ${timezone}`;
  } catch {
    return t ? t('{value}（时区无效）', { value }) : `${value}（时区无效）`;
  }
}
