import { mixedInput } from './allocation-mixed-input.ts';
import { UiInputError } from '../../shared/input-error.ts';
import {
  AllocationConfigurationSchema,
  AllocationSnapshotSchema,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
import type {
  AllocationConfiguration,
  AllocationSnapshot,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
const text = (form: FormData, key: string): string => {
  const value = String(form.get(key) ?? '').trim();
  if (!value) throw new UiInputError('请完整填写资金、费用、权重和数据来源；零值也需要明确填写。');
  return value;
};
export function allocationMinor(value: string): string {
  if (!/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/.test(value))
    throw new UiInputError('金额须为非负美元，最多两位小数。');
  const [whole, fraction = ''] = value.split('.');
  return (BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, '0'))).toString();
}
export function allocationMoney(value: string): string {
  const n = BigInt(value);
  if (n < 0n) return '-' + allocationMoney(String(-n));
  return `${n / 100n}.${String(n % 100n).padStart(2, '0')}`;
}
function bps(value: string): number {
  const amount = Number(allocationMinor(value));
  if (amount < 1 || amount > 10000)
    throw new UiInputError('权重须大于0且不超过100%，最多两位小数。');
  return amount;
}
export function allocationConfiguration(
  form: FormData,
  sleeveCount: number,
): AllocationConfiguration {
  const parsed = AllocationConfigurationSchema.safeParse({
    name: text(form, 'name'),
    accountId: text(form, 'accountId'),
    environment: 'PAPER',
    currency: 'USD',
    ...Object.fromEntries(
      [
        'capitalMinor',
        'pauseBelowNavMinor',
        'cashReserveMinor',
        'feePerOrderMinor',
        'minimumTradeMinor',
      ].map((key) => [key, allocationMinor(text(form, key))]),
    ),
    maxSnapshotAgeSeconds: Number(text(form, 'maxSnapshotAgeSeconds')),
    schedule:
      form.get('daily') === 'on'
        ? {
            kind: form.get('frequency') ?? 'DAILY',
            ...(form.get('frequency') === 'WEEKLY'
              ? { weekday: Number(text(form, 'weekday')) }
              : form.get('frequency') === 'MONTHLY'
                ? { monthDay: Number(text(form, 'monthDay')) }
                : {}),
            timeZone: text(form, 'timeZone'),
            localTime: text(form, 'localTime'),
          }
        : null,
    sleeves: Array.from({ length: sleeveCount }, (_, index) => ({
      strategyVersionId: text(form, `strategy-${index}`),
      weightBps: bps(text(form, `weight-${index}`)),
      targets: text(form, `targets-${index}`)
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .map((line) => {
          const parts = line.split(',').map((cell) => cell.trim());
          if (parts.length !== 2 && parts.length !== 3)
            throw new UiInputError('每行填写代码,目标百分比，可追加 STOCK、ETF 或 OPTION。');
          return {
            symbol: parts[0],
            weightBps: bps(parts[1]!),
            ...(parts[2] !== undefined ? { assetClass: parts[2] } : {}),
          };
        }),
    })),
    acknowledgedResearchOnly: form.get('acknowledged') === 'on',
  });
  if (!parsed.success)
    throw new UiInputError(
      '请核对账户、资金、策略权重、快照有效期、时区与明确确认；不会填补缺项。',
    );
  return parsed.data;
}
export function allocationSnapshot(form: FormData, accountId: string): AllocationSnapshot {
  if (form.get('mixed') === 'on') return mixedInput(form, accountId, allocationMinor);
  const hasOrders = form.get('hasOpenOrders') === 'on';
  const parsed = AllocationSnapshotSchema.safeParse({
    accountId,
    currency: 'USD',
    asOf: text(form, 'asOf'),
    source: text(form, 'source'),
    authority: 'USER_CONFIRMED_SNAPSHOT',
    cashMinor: allocationMinor(text(form, 'cash')),
    completeLongOnlyStocks: form.get('complete') === 'on',
    noOpenOrdersOrOtherObligations: !hasOrders && form.get('obligations') === 'on',
    ...(hasOrders
      ? {
          openStockOrders: {
            cashBasis:
              form.get('totalCashConfirmed') === 'on'
                ? 'TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS'
                : undefined,
            coverageConfirmed: form.get('orderCoverage') === 'on',
            noOtherObligations: form.get('obligations') === 'on',
            cashIncludesFees: form.get('orderFees') === 'on',
            orders: text(form, 'orderReservations')
              .split(/\r?\n/)
              .filter((line) => line.trim())
              .map((line) => {
                const parts = line.split(',').map((cell) => cell.trim());
                if (parts.length !== 6 || !/^\d+$/.test(parts[3]!))
                  throw new UiInputError(
                    '每行挂单填写：来源订单ID,代码,BUY或SELL,剩余整股数,限价美元,含费现金占用美元。',
                  );
                return {
                  orderId: parts[0],
                  symbol: parts[1],
                  side: parts[2],
                  remainingQuantity: Number(parts[3]),
                  limitPriceMinor: allocationMinor(parts[4]!),
                  cashReservedMinor: allocationMinor(parts[5]!),
                };
              }),
          },
        }
      : {}),
    positions: text(form, 'positions')
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => {
        const parts = line.split(',').map((cell) => cell.trim());
        if (parts.length !== 3 || !/^\d+$/.test(parts[1]!))
          throw new UiInputError('每行持仓填写：证券代码,非负整数股数,单股美元价格。');
        return {
          symbol: parts[0],
          quantity: Number(parts[1]),
          priceMinor: allocationMinor(parts[2]!),
        };
      }),
  });
  if (!parsed.success)
    throw new UiInputError(
      '请核对完整快照的账户、时间、金额、股数、挂单和本人确认；不会填补缺项。',
    );
  return parsed.data;
}
