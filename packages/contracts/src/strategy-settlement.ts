import { z } from 'zod';
const id = z.string().trim().min(1).max(160);
const cents = z.number().int().safe();
const date = z.iso.date();
const Instrument = z.discriminatedUnion('assetClass', [
  z.strictObject({ symbol: id, assetClass: z.literal('STOCK') }),
  z.strictObject({ symbol: id, assetClass: z.literal('ETF') }),
  z.strictObject({
    symbol: id,
    assetClass: z.literal('OPTION'),
    underlying: id,
    right: z.enum(['CALL', 'PUT']),
    expiration: date,
    strike: z
      .string()
      .regex(/^(?:0|[1-9]\d{0,13})\.\d{2}$/)
      .refine((v) => v !== '0.00'),
    multiplier: z.number().int().positive().max(1000000),
    standardDeliverableVerified: z.literal(true),
  }),
]);
const Movement = z.strictObject({
  id,
  date,
  kind: z.enum(['DIVIDEND', 'INTEREST', 'TAX', 'FEE']),
  amountCents: cents.refine((n) => n !== 0),
});
export const StrategySettlementSchema = z.strictObject({
  complete: z.literal(true),
  versionId: id,
  accountLabel: id,
  sourceRef: id,
  instruments: z.array(Instrument).max(2000),
  executions: z
    .array(z.strictObject({ executionId: id, priceCents: cents.nonnegative() }))
    .max(100000),
  otherCash: z.array(Movement).max(10000),
});
export const StrategyReconciliationSchema = z.strictObject({
  basis: z.literal('RECORD_INTERNAL'),
  sourceRef: id,
  accountLabel: id,
  instruments: StrategySettlementSchema.shape.instruments,
  otherCash: StrategySettlementSchema.shape.otherCash,
  balances: z.array(z.strictObject({ date, cashCents: cents, valueCents: cents })).max(10000),
});
export type StrategySettlement = z.infer<typeof StrategySettlementSchema>;
export type StrategyInstrument = z.infer<typeof Instrument>;
export type StrategyReconciliation = z.infer<typeof StrategyReconciliationSchema>;
