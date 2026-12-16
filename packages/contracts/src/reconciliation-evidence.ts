import { z } from 'zod';
import { StatementObservationItemSchema } from './statement-observation.ts';
const id = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => value.trim() === value);
const nullable = z.string().max(512).nullable();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.number().int().nonnegative();
const issues = z.array(z.string().min(1).max(80)).max(40);
const amount = z.string().regex(/^-?\d{1,32}(?:\.\d{1,8})?$/);
const link = z.strictObject({
  ledgerEventId: id,
  cashEventId: id,
  executionId: id.nullable(),
  instrumentId: z.string().regex(/^[1-9]\d{0,14}$/),
});
export const StatementLinksSchema = z.strictObject({
  confirmed: z.literal(true),
  items: z
    .array(link)
    .min(1)
    .max(2000)
    .refine(
      (rows) =>
        (['ledgerEventId', 'cashEventId', 'executionId'] as const).every((key) => {
          const ids = rows.map((row) => row[key]).filter((value) => value !== null);
          return ids.length === new Set(ids).size;
        }),
      'Each event, fill and movement can only be used once.',
    ),
});
const order = z.strictObject({
  intentId: nullable,
  orderId: nullable,
  clientOrderId: nullable,
  instrumentId: nullable,
  side: nullable,
  currency: nullable,
  brokerStatus: nullable,
  localStatus: nullable,
  brokerQuantity: amount.nullable(),
  localQuantity: amount.nullable(),
  brokerFilled: amount.nullable(),
  localFilled: amount.nullable(),
  brokerRemaining: amount.nullable(),
  localRemaining: amount.nullable(),
  status: z.enum(['MATCH', 'DIFFERENCE', 'UNRESOLVED', 'CONFLICT', 'LOCAL_ONLY', 'SNAPSHOT_ONLY']),
  issues,
});
const opening = z.strictObject({
  symbol: id,
  throughDate: z.iso.date().nullable(),
  status: z.enum(['LEGACY_UNSPECIFIED', 'DECLARED_NO_RECORDED_OVERLAP', 'RECORDED_OVERLAP']),
  openingNet: amount.nullable(),
  recordedNet: amount.nullable(),
  overlappingTradeIds: z.array(id),
  unmappedTrades: count,
});
const event = z
  .strictObject({
    symbol: id,
    tradeId: id,
    eventId: id,
    kind: z.enum([
      'OPTION_OPEN',
      'OPTION_CLOSE',
      'DELIVERY',
      'LONG_OPEN',
      'LONG_CLOSE',
      'LONG_EXPIRY',
    ]),
    day: z.iso.date(),
    units: z.enum(['CONTRACTS', 'SHARES']),
    quantity: amount,
    side: z.enum(['BUY', 'SELL', 'NONE']),
    contractRef: nullable,
    sourceRef: z.string().min(1).max(500),
    netUsd: amount,
    link: link.nullable(),
    bookedNet: amount.nullable(),
    executionNet: amount.nullable(),
    status: z.enum(['MATCH_DECLARED', 'DIFFERENCE', 'UNRESOLVED', 'NOT_LINKED']),
    issues,
  })
  .refine((e) =>
    e.kind === 'LONG_EXPIRY'
      ? e.side === 'NONE' && e.link === null && e.netUsd === '0'
      : e.side !== 'NONE',
  );
export const FixedComparisonSchema = z.strictObject({
  snapshotHash: hash,
  ledgerHash: hash,
  ordersHash: hash,
  bindingsHash: hash,
  brokerOrders: z.array(order).max(20000),
  orderCoverage: z.enum(['COMPLETE', 'PARTIAL', 'UNAVAILABLE']),
  openings: z.array(opening).max(1000),
  events: z.array(event).max(30000),
  cashCoverage: z
    .array(
      z.strictObject({
        currency: nullable,
        observedCash: amount.nullable(),
        settledCash: amount.nullable(),
        at: nullable,
        status: z.enum([
          'MATCH_DECLARED',
          'DIFFERENCE_DECLARED',
          'UNVERIFIED',
          'UNRESOLVED',
          'NO_STATEMENT',
          'AMBIGUOUS_CURRENCY',
          'CLOSING_TIME_MISMATCH',
        ]),
      }),
    )
    .max(1020),
  observations: z.array(StatementObservationItemSchema).max(2000),
  conflicts: count,
});
export type StatementLinks = z.infer<typeof StatementLinksSchema>;
