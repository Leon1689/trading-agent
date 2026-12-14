import { z } from 'zod';
export const AmendmentPriceSchema = z
  .string()
  .regex(/^\d{1,8}(?:\.\d{1,4})?$/)
  .refine((s) => Number(s) > 0);
const price = AmendmentPriceSchema;
export const AmendmentStageSchema = z.enum([
  'SUBMITTING',
  'AWAITING_REPLY',
  'ACKNOWLEDGED',
  'UNKNOWN',
  'ABORTED',
  'OBSERVED',
  'CLOSED',
  'DECLINED',
  'REJECTED',
]);
export const AmendmentActionSchema = z.enum(['MODIFY', 'ACCEPT', 'DECLINE']);
export const AmendmentMessageSchema = z.string().trim().min(1).max(4000);
export const AmendmentStateSchema = z
  .strictObject({
    id: z.string().uuid(),
    revision: z.number().int().positive().safe(),
    stage: AmendmentStageSchema,
    action: AmendmentActionSchema,
    originalLimit: price,
    targetLimit: price,
    requestedAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    observedLimit: price.nullable(),
    warnings: z.array(AmendmentMessageSchema).max(10),
    brokerStatus: z.string().min(1).max(100).nullable(),
  })
  .refine(
    (v) =>
      Number(v.originalLimit) !== Number(v.targetLimit) &&
      (v.stage === 'AWAITING_REPLY') === v.warnings.length > 0 &&
      (v.stage !== 'OBSERVED' ||
        (v.observedLimit !== null && Number(v.targetLimit) === Number(v.observedLimit))) &&
      Date.parse(v.requestedAt) <= Date.parse(v.updatedAt),
  );
export type AmendmentState = z.infer<typeof AmendmentStateSchema>;
export type AmendmentAction = z.infer<typeof AmendmentActionSchema>;
