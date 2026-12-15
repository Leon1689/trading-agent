import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { WheelCollateralViewSchema, WheelCollateralBindingSchema } from './wheel-collateral.ts';

export const OrderResourceReviewSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  checkedAt: z.iso.datetime(),
  snapshot: WheelCollateralBindingSchema.optional(),
  otherSubmittedOrders: z.number().int().min(0).max(20000),
  version: z.string().min(1).max(256),
  scope: z.literal('LOCAL_ORDER_RECORDS'),
});

export const WheelOrderResourceLinksSchema = z
  .array(
    z.strictObject({
      orderId: z.string().min(1).max(200),
      orderRevision: z.number().int().min(1),
      resourceId: z.string().min(1).max(120),
    }),
  )
  .max(20000);
export const WheelOrderResourcesSchema = z.strictObject({
  id: z.string().min(1).max(200),
  revision: z.number().int().min(1),
  accountId: IbkrPaperAccountIdSchema,
  scope: z.literal('LOCAL_ORDER_RECORDS'),
  collateral: WheelCollateralViewSchema.optional(),
  items: z
    .array(
      z.strictObject({
        orderId: z.string().min(1).max(200),
        orderRevision: z.number().int().min(1),
        clientOrderId: z.string().min(1).max(200),
        brokerOrderId: z.string().min(1).max(200).nullable(),
        kind: z.enum(['CC', 'CSP', 'STOCK_SELL']),
        symbol: z.string().min(1).max(32),
        currency: z.string().regex(/^[A-Z]{3}$/),
        quantity: z.number().finite().positive(),
        multiplier: z.number().int().positive().nullable(),
        strike: z
          .string()
          .regex(/^\d+(?:\.\d+)?$/)
          .nullable(),
        state: z.string().min(1).max(50),
      }),
    )
    .max(20000),
  recheckAfter: z.iso.datetime().nullable(),
  unresolved: z.boolean(),
});
export type WheelOrderResources = z.infer<typeof WheelOrderResourcesSchema>;

export const RecordedWheelSchema = z.object({
  input: z.object({ snapshotBinding: z.unknown().optional() }).catchall(z.unknown()),
  resourceLinks: WheelOrderResourceLinksSchema,
});
export const PreviewFeeSchema = z.object({
  whatIf: z.object({
    amount: z.union([
      z.object({
        commission: z
          .union([z.number().finite(), z.string()])
          .transform(String)
          .pipe(z.string().regex(/^\d{1,13}(?:\.\d{1,6})?$/)),
        currency: z.literal('USD'),
      }),
      z.object({
        commission: z
          .string()
          .regex(/^\d{1,13}(?:\.\d{1,6})? USD$/)
          .transform((value) => value.slice(0, -4)),
        currency: z.literal('USD').optional(),
      }),
    ]),
  }),
});
const amount = z.string().regex(/^-?\d{1,30}(?:\.\d{1,6})?$/);
export const FrozenCoverageSchema = z.discriminatedUnion('strategy', [
  z.object({
    strategy: z.literal('CC'),
    position: z.object({ availableShares: amount, reservedShares: amount, proposedShares: amount }),
  }),
  z.object({
    strategy: z.literal('CSP'),
    cashCoverage: z.object({
      existingAssignmentDemand: amount,
      proposedAssignmentDemand: amount,
      deductedExistingReserves: amount,
      fees: amount,
      buffer: amount,
      remaining: amount,
    }),
  }),
]);
