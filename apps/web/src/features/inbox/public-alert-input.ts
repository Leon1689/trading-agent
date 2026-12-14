import { alertInputSchema } from '../../../../../packages/contracts/src/alerts.ts';
import {
  PublicAlertTargetSchema,
  publicRoute,
} from '../../../../../packages/contracts/src/public-alerts.ts';
import { UiInputError } from '../../shared/input-error.ts';

const invalid = (): never => {
  throw new UiInputError('请核对公开来源、阈值、时区、时间范围和检查间隔。');
};
export function publicAlertInput(
  form: FormData,
  bound?: { id: string; outcomeIndex: number; label: string; side: 'bid' | 'ask' },
): ReturnType<typeof alertInputSchema.parse> {
  const text = (name: string): string => String(form.get(name) ?? '').trim();
  const int = (name: string): number =>
    /^\d+$/.test(text(name)) && Number.isSafeInteger(Number(text(name)))
      ? Number(text(name))
      : invalid();
  const ms = (name: string): number => {
    const v = text(name);
    if (!/^(?:\d+|\d*\.\d{1,5})$/.test(v)) return invalid();
    const [whole, part = ''] = v.split('.');
    const ticks = BigInt(whole || '0') * 60000n + (BigInt(part.padEnd(5, '0')) * 6n) / 10n;
    if (
      (BigInt(part.padEnd(5, '0')) * 6n) % 10n !== 0n ||
      ticks <= 0n ||
      ticks > BigInt(Number.MAX_SAFE_INTEGER)
    )
      return invalid();
    return Number(ticks);
  };
  const kind = bound ? 'CLOB' : text('publicKind');
  const thresholdText = text('threshold').replace(/^\./, '0.');
  const target = PublicAlertTargetSchema.safeParse(
    kind === 'TWSE_CLOSE'
      ? { kind, code: text('code'), maxLagDays: int('maxLagDays'), thresholdText }
      : kind === 'CLOB'
        ? {
            kind,
            marketId: bound?.id ?? text('marketId'),
            outcomeIndex: bound?.outcomeIndex ?? int('outcomeIndex'),
            outcomeLabel: bound?.label ?? text('outcomeLabel'),
            side: bound?.side ?? text('side'),
            thresholdText,
          }
        : {
            kind: 'EVENTS',
            requested:
              kind === 'COMPANY'
                ? { symbol: text('symbol').toUpperCase(), cik: text('cik') }
                : { category: kind },
            keyword: text('keyword') || null,
            since: text('since'),
            lookbackHours: int('lookback'),
          },
  );
  if (!target.success) return invalid();
  const event = target.data.kind === 'EVENTS';
  const data = alertInputSchema.safeParse({
    name: text('name'),
    ...publicRoute(target.data),
    publicTarget: target.data,
    comparator: event ? 'gte' : text('comparator'),
    threshold: event ? int('threshold') : Number(thresholdText),
    intervalMs: ms('interval'),
    maxAgeMs: ms('maxAge'),
    once: form.get('once') === 'on',
    timezone: text('timezone'),
  });
  return data.success ? data.data : invalid();
}
