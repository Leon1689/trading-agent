import { z } from 'zod';
import {
  PaperAccountSchema,
  PaperOwnerSchema,
  PaperOrderBookSchema,
  paperOwnerMatches,
  PaperPortfolioAccountSchema,
  portfolioAccountMatches,
  ClientOrderIdSchema,
  PaperReplyIdSchema,
  PaperOrderIdSchema,
} from './ibkr-paper.ts';
import { FxRateSchema } from './paper-conversion.ts';
const decimal = z
  .union([z.string(), z.number().finite()])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,16}(?:\.\d{1,10})?$/));
const numeric = z
  .union([z.number().int().positive().safe(), z.string().regex(/^[1-9]\d{0,14}$/)])
  .transform(Number);
const stamp = z
  .number()
  .int()
  .positive()
  .safe()
  .refine((x) => x >= 1000000000 && x < 10000000000000 && (x < 10000000000 || x >= 1000000000000));
export const FxPayloadSchema = z.strictObject({
  acctId: PaperAccountSchema,
  cOID: ClientOrderIdSchema,
  conid: z.number().int().positive().safe(),
  ticker: z.string().regex(/^(EUR|GBP|AUD|NZD)\.USD$/),
  orderType: z.literal('MKT'),
  side: z.literal('BUY'),
  tif: z.literal('DAY'),
  isCcyConv: z.literal(true),
  fxQty: z
    .number()
    .positive()
    .max(99999999999.99)
    .refine((v) => /^\d{1,11}(?:\.\d{1,2})?$/.test(String(v))),
});
export const FxEnvelopeSchema = z.strictObject({ orders: z.tuple([FxPayloadSchema]) });
export type FxPayload = z.infer<typeof FxPayloadSchema>;
export const PairListSchema = z.record(
  z.string().regex(/^[A-Z]{3}$/),
  z
    .array(
      z.object({
        symbol: z.string().min(1).max(50),
        conid: numeric,
        ccyPair: z.string().regex(/^[A-Z]{3}$/),
      }),
    )
    .max(500),
);
export const FxQuoteListSchema = z
  .array(
    z.object({
      conid: numeric,
      '84': decimal.pipe(FxRateSchema),
      '86': decimal.pipe(FxRateSchema),
      '6509': z.string().regex(/^R[pP]?B?$/),
      _updated: stamp,
    }),
  )
  .length(1);
export const FxAccountsSchema = z
  .array(
    PaperPortfolioAccountSchema.extend({ currency: z.string().optional() }).refine(
      portfolioAccountMatches,
    ),
  )
  .max(10000);
export const FxLedgerSchema = z.object({
  USD: PaperOwnerSchema.extend({
    acctcode: PaperAccountSchema,
    currency: z.literal('USD'),
    settledcash: decimal,
    cashbalance: decimal,
    timestamp: stamp,
    exchangerate: decimal.refine((s) => Number(s) === 1),
  }).refine((row) => paperOwnerMatches(row, row.acctcode)),
});
export const FxSummarySchema = PaperOwnerSchema.extend({
  accountcode: z.object({ value: PaperAccountSchema, isNull: z.literal(false), timestamp: stamp }),
  availablefunds: PaperOwnerSchema.extend({
    amount: decimal,
    currency: z.literal('USD'),
    isNull: z.literal(false),
    timestamp: stamp,
  }),
}).refine(
  (row) =>
    paperOwnerMatches(row, row.accountcode.value) &&
    paperOwnerMatches(row.availablefunds, row.accountcode.value),
);
export const FxPositionsSchema = z
  .array(
    PaperOwnerSchema.extend({
      acctId: PaperAccountSchema,
      assetClass: z.literal('STK'),
      currency: z.literal('USD'),
      position: decimal,
      conid: numeric,
    }).refine((row) => paperOwnerMatches(row, row.acctId)),
  )
  .max(99);
export const FxOrderListSchema = PaperOrderBookSchema.extend({
  orders: z
    .array(
      PaperOwnerSchema.extend({
        orderId: PaperOrderIdSchema,
        status: z.string().min(1),
        order_ref: z.string().optional(),
      }).passthrough(),
    )
    .max(999),
});
export const FxListedOrderSchema = z.object({
  conid: numeric,
  order_ref: ClientOrderIdSchema,
  orderId: PaperOrderIdSchema,
  secType: z.literal('CASH'),
  ticker: z.string().max(20),
  cashCcy: z.literal('USD'),
  side: z.enum(['BUY', 'B']),
  timeInForce: z.literal('DAY'),
  orderType: z.enum(['Market', 'MKT', 'MARKET']),
  origOrderType: z.literal('MKT').optional(),
  isCcyConv: z.literal(true).optional(),
  totalSize: decimal,
  filledQuantity: decimal,
  remainingQuantity: decimal,
  avgPrice: decimal.nullish(),
  status: z.string().min(1),
});
const notice = z.string().trim().min(1).max(4000);
export const FxSubmissionSchema = z.union([
  z.strictObject({ error: notice }),
  z
    .array(
      z.union([
        z.strictObject({
          id: PaperReplyIdSchema,
          message: z.array(notice).min(1).max(10),
          messageIds: z.array(z.string().min(1).max(120)).max(10).optional(),
          isSuppressed: z.literal(false).optional(),
        }),
        z.strictObject({
          order_id: PaperOrderIdSchema.pipe(z.string().regex(/^[1-9]\d{0,29}$/)),
          order_status: z.enum([
            'Submitted',
            'PreSubmitted',
            'PendingSubmit',
            'Filled',
            'Rejected',
            'Cancelled',
            'Canceled',
            'PartiallyFilled',
          ]),
          local_order_id: ClientOrderIdSchema.optional(),
          warning_message: notice.optional(),
          text: notice.optional(),
          encrypt_message: z.string().max(20).optional(),
        }),
      ]),
    )
    .length(1),
]);
export const FxCancelReplySchema = z.strictObject({
  msg: notice,
  order_id: PaperOrderIdSchema,
  conid: z.number().int().safe(),
  account: PaperAccountSchema.nullable(),
});
