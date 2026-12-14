import { z } from 'zod';
import {
  ClientOrderIdSchema,
  PaperOrderIdSchema,
  PaperPayloadSchema,
  PaperAccountSchema,
  PaperOwnerSchema,
  PaperOrderBookSchema,
  paperOwnerMatches,
  PaperReplyIdSchema,
} from './ibkr-paper.ts';
import { AmendmentMessageSchema, AmendmentPriceSchema } from './amendment-state.ts';
const whole = z.union([
  z.number().int().nonnegative().safe(),
  z
    .string()
    .regex(/^\d{1,15}(?:\.0+)?$/)
    .transform(Number),
]);
const limit = z
  .union([z.number().finite().positive(), z.string()])
  .transform(String)
  .pipe(AmendmentPriceSchema);
const type = z.enum(['LMT', 'LIMIT', 'Limit']);
const tif = z.enum(['DAY', 'GTC']);
export const AmendmentPayloadSchema = PaperPayloadSchema.refine(
  (x) =>
    x.secType === String(x.conid) + ':STK' &&
    x.price < 1e8 &&
    AmendmentPriceSchema.safeParse(String(x.price)).success,
);
export const AmendmentOrdersSchema = PaperOrderBookSchema.extend({
  orders: z
    .array(
      PaperOwnerSchema.extend({
        orderId: PaperOrderIdSchema,
        order_ref: z.string().optional(),
        conid: whole,
        status: z.string(),
      }).passthrough(),
    )
    .max(999),
});
export const AmendmentOpenOrderSchema = z
  .object({
    orderId: PaperOrderIdSchema,
    order_ref: ClientOrderIdSchema,
    conid: whole,
    conidex: z.string().optional(),
    side: z.enum(['BUY', 'SELL']),
    secType: z.literal('STK'),
    ticker: z.string(),
    cashCcy: z.literal('USD'),
    orderType: type,
    origOrderType: type.optional(),
    timeInForce: tif,
    tif: tif.optional(),
    totalSize: whole,
    filledQuantity: whole,
    remainingQuantity: whole,
    price: limit.optional(),
    limitPrice: limit.optional(),
    outsideRTH: z.literal(false).optional(),
    parentId: z.union([z.literal('0'), z.literal(0)]).nullish(),
    ocaGroup: z.literal('').nullish(),
    status: z.string().min(1).max(100),
  })
  .refine(
    (x) =>
      (x.price !== undefined || x.limitPrice !== undefined) &&
      (!x.price || !x.limitPrice || Number(x.price) === Number(x.limitPrice)) &&
      (!x.tif || x.tif === x.timeInForce) &&
      (!x.conidex || x.conidex === String(x.conid)),
  );
export const AmendmentDetailSchema = PaperOwnerSchema.extend({
  error: z.literal('').nullish(),
  account: PaperAccountSchema,
  order_id: PaperOrderIdSchema,
  conid: whole,
  sec_type: z.literal('STK'),
  symbol: z.string(),
  order_type: type,
  tif,
  order_status: z.string(),
  order_not_editable: z.boolean(),
  size: whole,
  cum_fill: whole,
  total_size: whole,
  side: z.enum(['BUY', 'SELL', 'B', 'S']),
  currency: z.literal('USD'),
  editable_fields: z.string().max(1000).optional(),
  deactivate_order: z.boolean().optional(),
  outside_rth: z.literal(false).optional(),
  limit_price: limit.optional(),
}).refine((row) => paperOwnerMatches(row, row.account));
export const AmendmentReplySchema = z.union([
  z.strictObject({ error: z.string().trim().min(1).max(4000) }),
  z
    .array(
      z.union([
        z.strictObject({
          order_id: PaperOrderIdSchema,
          order_status: z.enum([
            'PendingSubmit',
            'PreSubmitted',
            'Submitted',
            'Filled',
            'Rejected',
            'Cancelled',
            'Canceled',
          ]),
          local_order_id: ClientOrderIdSchema.optional(),
          encrypt_message: z.string().optional(),
        }),
        z.strictObject({
          id: PaperReplyIdSchema,
          message: z.array(AmendmentMessageSchema).min(1).max(10),
          messageIds: z.array(z.string().min(1).max(100)).max(10).optional(),
          isSuppressed: z.literal(false).optional(),
        }),
      ]),
    )
    .length(1),
]);
