import { z } from 'zod';

// Source metadata is retained in its original snapshot. Only these fields can fund a review.
const id = z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/);
const symbol = z.string().regex(/^[A-Z][A-Z0-9.-]{0,23}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const amount = z
  .union([z.string(), z.number().finite()])
  .transform(String)
  .pipe(z.string().regex(/^-?\d{1,13}(?:\.\d{1,6})?$/));
const time = z.iso.datetime({ offset: true });
const position = z.object({
  accountId: id.optional(),
  instrumentId: id,
  assetClass: z.enum(['STK', 'STOCK', 'OPT', 'OPTION']),
  symbol: z.string().min(1).max(160).nullish(),
  underlyingSymbol: symbol.nullish(),
  currency,
  quantity: amount,
  multiplier: amount.nullish(),
  right: z.enum(['C', 'P', 'CALL', 'PUT']).nullish(),
  strike: amount.nullish(),
  expiration: z.string().max(10).nullish(),
  settlementType: z.string().max(50).nullish(),
  standardDeliverableVerified: z.boolean().nullish(),
  deliverableShares: amount.nullish(),
});
const reserve = z.object({ obligationId: id, currency, amount });
const cash = z.object({
  accountId: id.optional(),
  currency,
  settledCash: amount.nullish(),
  asOf: time.nullish(),
  settledAvailable: amount.nullish(),
  deductedReserves: z.array(reserve).max(1000).nullish(),
  otherReserved: amount.nullish(),
});
const order = position.omit({ quantity: true }).extend({
  orderId: id,
  clientOrderId: id.optional(),
  side: z.enum(['BUY', 'SELL']),
  positionEffect: z.enum(['OPEN', 'CLOSE']),
  remainingQuantity: amount,
  filledQuantity: amount,
  quantity: amount,
  status: z.enum([
    'Submitted',
    'PreSubmitted',
    'PendingCancel',
    'Filled',
    'Cancelled',
    'Canceled',
    'Expired',
    'Rejected',
  ]),
});
const reservation = z.object({
  id,
  accountId: id.optional(),
  symbol,
  currency,
  shares: amount,
  orderId: id.optional(),
});
export const WheelCollateralSourceSchema = z.object({
  id: z.string().trim().min(1).max(160),
  revision: z.number().int().positive(),
  immutable: z.literal(true),
  source: z.string().trim().min(1).max(300),
  accountId: id,
  mode: z.enum(['live', 'synthetic']),
  inputAuthority: z.enum(['SYNTHETIC_FIXTURE', 'BROKER_REPORTED']),
  asOf: time,
  receivedAt: time,
  missing: z.array(z.string()).max(0).optional(),
  data: z.object({
    accountId: id,
    positions: z.array(position).max(10000),
    cash: z.array(cash).max(1000),
    orders: z.array(order).max(10000),
    stockReservations: z.array(reservation).max(1000).optional(),
    coverage: z.object({
      positionsComplete: z.literal(true),
      ordersComplete: z.literal(true),
      accountAtomic: z.literal(true),
      stockReservationsComplete: z.boolean().optional(),
      cashReservationsComplete: z.boolean().optional(),
    }),
  }),
});
export const WheelCollateralBindingSchema = z.strictObject({
  id: z.string().min(1).max(160),
  revision: z.number().int().positive(),
  asOf: time,
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  mode: z.enum(['live', 'synthetic']),
});
const obligation = z.strictObject({
  id,
  strategy: z.enum(['CC', 'CSP']),
  symbol,
  currency,
  contracts: z.number().int().positive().max(1000000),
  multiplier: z.number().int().positive().max(1000000),
  strike: amount,
  expiration: z.iso.date(),
  held: z.number().int().nonnegative(),
  working: z.number().int().nonnegative(),
});
export const WheelCollateralIssueSchema = z.enum([
  'INCOMPLETE',
  'IDENTITY',
  'CASH',
  'DELIVERABLE',
  'ORDERS',
  'SHARES',
  'TIME',
  'PERMISSION',
  'SYNTHETIC',
  'MISSING',
]);
// The read-only task DTO also supports the existing PAPER observation label.
// This projection has no revision or execution authority and cannot bind an approval.
export const WheelCollateralObservationSchema = WheelCollateralSourceSchema.omit({
  inputAuthority: true,
  revision: true,
}).extend({ mode: z.enum(['PAPER', 'live', 'synthetic']) });
export const WheelBriefCollateralSchema = z.strictObject({
  sharesIssue: WheelCollateralIssueSchema.nullable(),
  cashIssue: WheelCollateralIssueSchema.nullable(),
  grossForPuts: amount.nullable(),
  settledAvailable: amount.nullable(),
  putDemand: amount.nullable(),
});
export const WheelCollateralViewSchema = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('REVIEW_REQUIRED'),
    reason: WheelCollateralIssueSchema,
  }),
  z.strictObject({
    status: z.literal('READY'),
    binding: WheelCollateralBindingSchema,
    source: z.string().max(300),
    availableShares: amount.nullable(),
    coveredShares: amount.nullable(),
    putDemand: amount.nullable(),
    grossForPuts: amount.nullable(),
    shares: amount.nullable(),
    settledCash: amount.nullable(),
    settledAvailable: amount.nullable(),
    otherReserved: amount.nullable(),
    reserves: z.array(reserve.strict()).max(1000).nullable(),
    obligations: z.array(obligation).max(1000),
    reservations: z.array(reservation.omit({ accountId: true }).strict()).max(1000),
    represented: z
      .array(z.strictObject({ orderId: z.string().min(1).max(200), resourceId: id }))
      .max(20000),
  }),
]);
export type WheelCollateralView = z.output<typeof WheelCollateralViewSchema>;
export type WheelCollateralBinding = z.output<typeof WheelCollateralBindingSchema>;
