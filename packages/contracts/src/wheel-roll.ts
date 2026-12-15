import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { OrderFieldsSchema } from './orders.ts';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive();
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const cents = z.string().regex(/^(?:0|[1-9]\d{0,17})$/);
const amount = z.string().regex(/^-?(?:0|[1-9]\d{0,29})$/);
export const RollAccountSchema = IbkrPaperAccountIdSchema;
export const WheelRollCreateSchema = z.strictObject({
  accountId: RollAccountSchema,
  closeOrderId: id,
  closeRevision: revision,
  openOrderId: id,
  openRevision: revision,
  closeEstimatedFeesCents: cents,
  openEstimatedFeesCents: cents,
});
export const WheelRollReadSchema = z.strictObject({ accountId: RollAccountSchema });
export const WheelRollReviewSchema = WheelRollReadSchema.extend({
  revision,
  observationHash: hash,
});
export const WheelRollLegSchema = z.strictObject({
  id,
  revision,
  fields: OrderFieldsSchema,
  state: z.string(),
  brokerStatus: z.string().nullable(),
  filledQuantity: z.number().int().nonnegative().nullable(),
  remainingQuantity: z.number().int().nonnegative().nullable(),
  completeSnapshot: z.boolean(),
  terminal: z.boolean(),
});
export const WheelRollObservationSchema = z.strictObject({
  close: WheelRollLegSchema,
  open: WheelRollLegSchema,
  ledgerRevision: z.number().int().nonnegative(),
  ledgerHash: hash,
});
export const WheelRollRecordSchema = z.object({
  id,
  revision,
  accountId: RollAccountSchema,
  symbol: z.string().min(1).max(24),
  closeOrderId: id,
  openOrderId: id,
  closeEstimatedFeesCents: cents,
  openEstimatedFeesCents: cents,
  originalClose: OrderFieldsSchema,
  originalOpen: OrderFieldsSchema,
  reviewed: WheelRollObservationSchema,
  reviewedHash: hash,
  createdAt: z.iso.datetime(),
  reviewedAt: z.iso.datetime(),
});
export const WheelRollViewSchema = z.strictObject({
  record: WheelRollRecordSchema,
  current: WheelRollObservationSchema,
  observationHash: hash,
  identityValid: z.boolean(),
  needsRecheck: z.boolean(),
  changes: z.array(z.enum(['CLOSE_ORDER', 'OPEN_ORDER', 'LEDGER', 'CONTRACT_IDENTITY'])),
  progress: z.enum(['UNRESOLVED', 'BOTH_FILLED', 'CLOSE_ONLY', 'OPEN_ONLY', 'PARTIAL', 'NO_FILLS']),
  estimate: z.strictObject({
    closeDebitCents: amount.nullable(),
    openCreditCents: amount.nullable(),
    feesCents: amount,
    netCreditCents: amount.nullable(),
  }),
  actualNetCreditCents: z.null(),
  actualFeesCents: z.null(),
  ledgerUpdated: z.literal(false),
  executionAuthorized: z.literal(false),
});
export const WheelRollListSchema = z.array(WheelRollViewSchema).max(500);
export type WheelRollCreate = z.infer<typeof WheelRollCreateSchema>;
export type WheelRollReview = z.infer<typeof WheelRollReviewSchema>;
export type WheelRollRecord = z.infer<typeof WheelRollRecordSchema>;
export type WheelRollObservation = z.infer<typeof WheelRollObservationSchema>;
export type WheelRollView = z.infer<typeof WheelRollViewSchema>;
