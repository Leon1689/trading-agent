import { DailyQuerySchema } from '../../../../../packages/contracts/src/daily-market.ts';
import type { RankOrder } from '../../../../../packages/contracts/src/daily-market.ts';
import type { MessageKey } from '../../shared/messages.ts';

export const orderLabels = {
  TRADES: '按成交笔数 · 活跃榜',
  SHARES: '按成交股数',
  AMOUNT: '按成交金额',
  GAIN: '涨额 · 从高到低',
  LOSS: '跌额 · 从低到高',
  GAIN_PCT: '涨幅 · 估算',
  LOSS_PCT: '跌幅 · 估算',
} as const satisfies Record<RankOrder, MessageKey>;

export function dailyInput(
  form: FormData,
  ranks: boolean,
  page: number,
  snapshot: string | undefined,
): ReturnType<typeof DailyQuerySchema.safeParse> {
  const value = (k: string): string => String(form.get(k) ?? '').trim();
  if (!ranks)
    return DailyQuerySchema.safeParse({
      kind: 'OVERVIEW',
      index: form.has('index'),
      ...(form.has('rates') ? { treasury: { year: Number(value('curveYear')) } } : {}),
    });
  return DailyQuerySchema.safeParse({
    kind: 'RANK',
    order: value('order'),
    page,
    size: Number(value('size')),
    ...(snapshot ? { snapshot } : {}),
    ...Object.fromEntries(
      ['search', 'industry', 'minTrades', 'minShares', 'minAmount']
        .map((k) => [k, value(k)] as const)
        .filter(([, v]) => !!v),
    ),
  });
}
export function sessionAt(at: string): {
  stamp: string;
  phase: 'WEEKEND' | 'POSSIBLE' | 'OUTSIDE';
} {
  const time = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Taipei',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(Date.parse(at));
  const day = new Date(time.slice(0, 10) + 'T00:00:00Z').getUTCDay();
  const hm = time.slice(11, 19);
  return {
    stamp: time,
    phase:
      day === 0 || day === 6
        ? 'WEEKEND'
        : hm >= '09:00:00' && hm <= '13:30:00'
          ? 'POSSIBLE'
          : 'OUTSIDE',
  };
}
