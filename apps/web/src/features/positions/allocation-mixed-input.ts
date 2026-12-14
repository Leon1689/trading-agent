import { UiInputError } from '../../shared/input-error.ts';
import {
  AllocationSnapshotSchema,
  type AllocationSnapshot,
} from '../../../../../packages/contracts/src/strategy-allocation.ts';
function invalid(): never {
  throw new UiInputError('请核对混合快照的代码、日期、合约乘数、数量、限价、现金和全部声明。');
}
function lines(form: FormData, key: string, count: number): string[][] {
  return String(form.get(key) ?? '')
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      const cells = line.split(',').map((cell) => cell.trim());
      if (cells.length !== count || cells.some((cell) => !cell)) invalid();
      return cells;
    });
}
function integer(cell: string): number {
  if (!/^-?(?:0|[1-9]\d*)$/.test(cell) || !Number.isSafeInteger(Number(cell))) invalid();
  return Number(cell);
}
export function mixedInput(
  form: FormData,
  accountId: string,
  minor: (s: string) => string,
): AllocationSnapshot {
  if (
    form.get('hasOpenOrders') === 'on' ||
    form.get('obligations') === 'on' ||
    form.get('complete') === 'on' ||
    form.get('orderReservations')
  )
    invalid();
  const parsed = AllocationSnapshotSchema.safeParse({
    accountId,
    currency: 'USD',
    authority: 'USER_CONFIRMED_SNAPSHOT',
    asOf: form.get('asOf'),
    source: form.get('source'),
    cashMinor: minor(String(form.get('cash') ?? '').trim()),
    completeLongOnlyStocks: false,
    noOpenOrdersOrOtherObligations: false,
    positions: lines(form, 'mixedEquities', 4).map(([assetClass, symbol, size, price]) => ({
      symbol,
      assetClass,
      quantity: integer(size!),
      priceMinor: minor(price!),
    })),
    mixed: {
      cashBasis: form.get('grossConfirmed') === 'on' ? 'GROSS_BEFORE_RESERVES' : undefined,
      delivery: form.get('deliveryConfirmed') === 'on' ? 'STANDARD_PHYSICAL_FULL_COVER' : undefined,
      completePositionsAndOrders: form.get('mixedConfirmed') === 'on',
      feesIncluded: form.get('mixedFees') === 'on',
      noOtherObligations: form.get('otherConfirmed') === 'on',
      options: lines(form, 'mixedOptions', 8).map(
        ([symbol, underlyingSymbol, expiration, right, strike, multiplier, size, price]) => ({
          symbol,
          underlyingSymbol,
          expiration,
          right,
          strikeMinor: minor(strike!),
          multiplier: integer(multiplier!),
          quantity: integer(size!),
          priceMinor: minor(price!),
        }),
      ),
      orders: lines(form, 'mixedOrders', 7).map(
        ([orderId, symbol, side, positionEffect, size, price, hold]) => ({
          orderId,
          symbol,
          side,
          positionEffect,
          remainingQuantity: integer(size!),
          limitPriceMinor: minor(price!),
          cashReservedMinor: minor(hold!),
        }),
      ),
    },
  });
  if (!parsed.success) invalid();
  return parsed.data;
}
