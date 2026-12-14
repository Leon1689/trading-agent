import { z } from 'zod';
import { DailyScheduleSchema } from './daily-schedule.ts';
export const AllocationCalendarSchema = z.discriminatedUnion('kind', [
  DailyScheduleSchema,
  DailyScheduleSchema.extend({
    kind: z.literal('WEEKLY'),
    weekday: z.number().int().min(1).max(7),
  }),
  DailyScheduleSchema.extend({
    kind: z.literal('MONTHLY'),
    monthDay: z.number().int().min(1).max(31),
  }),
]);
const symbol = z.string().regex(/^[A-Z][A-Z0-9.-]{0,23}$/);
const minor = z.string().regex(/^(0|[1-9]\d{0,15})$/);
const positive = minor.refine((v) => v !== '0');
const calculated = z.string().regex(/^(0|[1-9]\d{0,30})$/);
const shares = z.number().int().min(0).max(1_000_000_000);
export const AllocationAssetClassSchema = z.enum(['STOCK', 'ETF', 'OPTION']);
export const AllocationEquitiesSchema = z
  .array(
    z.strictObject({
      symbol,
      assetClass: z.enum(['STOCK', 'ETF']),
      quantity: shares,
      priceMinor: positive,
    }),
  )
  .min(1)
  .max(200)
  .refine((rows) => new Set(rows.map((row) => row.symbol)).size === rows.length);
export const AllocationContractSchema = z.strictObject({
  underlyingSymbol: z.string().regex(/^[A-Z][A-Z0-9.]{0,5}$/),
  expiration: z.iso.date().refine((date) => date.startsWith('20')),
  right: z.enum(['CALL', 'PUT']),
  strikeMinor: positive.refine((amount) => BigInt(amount) <= 9999999n),
  multiplier: z.literal(100),
});
export const MixedCoverageSchema = z.strictObject({
  cashBasis: z.literal('GROSS_BEFORE_RESERVES'),
  delivery: z.literal('STANDARD_PHYSICAL_FULL_COVER'),
  completePositionsAndOrders: z.literal(true),
  feesIncluded: z.literal(true),
  noOtherObligations: z.literal(true),
  options: z
    .array(
      AllocationContractSchema.extend({
        symbol,
        quantity: z.number().int().min(-1_000_000).max(1_000_000),
        priceMinor: positive,
      }),
    )
    .max(250)
    .refine((rows) => new Set(rows.map((row) => row.symbol)).size === rows.length),
  orders: z
    .array(
      z.strictObject({
        orderId: z
          .string()
          .min(1)
          .max(160)
          .refine((v) => v.trim() === v),
        symbol,
        side: z.enum(['BUY', 'SELL']),
        positionEffect: z.enum(['OPEN', 'CLOSE']),
        remainingQuantity: shares.refine((v) => v > 0),
        limitPriceMinor: positive,
        cashReservedMinor: minor,
      }),
    )
    .max(500)
    .refine((rows) => new Set(rows.map((row) => row.orderId)).size === rows.length),
});
export const MixedReservationsSchema = z.strictObject({
  optionValueMinor: z.string().regex(/^(0|-?[1-9]\d{0,30})$/),
  orderCashMinor: calculated,
  deliveryCashMinor: calculated,
  plannedDeliveryCashMinor: calculated,
  availableBeforeBuysMinor: calculated,
  availableAfterBuysMinor: calculated,
  blockedSymbols: z.array(symbol),
  shares: z.array(
    z.strictObject({
      symbol,
      held: shares,
      orders: shares,
      delivery: shares,
      plannedDelivery: shares,
      plannedSales: shares,
      free: shares,
    }),
  ),
  options: z.array(
    z.strictObject({
      symbol,
      held: z.number().int(),
      pendingOpen: z.number().int(),
      pendingClose: shares,
      deliveryCashMinor: calculated,
      deliveryShares: shares,
    }),
  ),
});
