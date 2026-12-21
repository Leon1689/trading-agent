import { z } from 'zod';
import {
  accountIdSchema,
  UniqueSessionAccountsSchema,
  IbkrPaperAccountIdSchema,
} from './account-id.ts';
import { OrderFieldsSchema, LookupStatusSchema } from './orders.ts';
const number = z.number().finite();
const scalar = z.union([z.string().max(4000), number]);
const conid = z.union([z.number().int().positive().safe(), z.string().regex(/^[1-9]\d{0,14}$/)]);
export const PaperAccountSchema = IbkrPaperAccountIdSchema;
export const PaperOrderIdSchema = z
  .union([z.string().regex(/^\d{1,30}$/), z.number().int().nonnegative().safe()])
  .transform(String);
export const PaperReplyIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,100}$/);
export const ClientOrderIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export const PaperOrderSchema = OrderFieldsSchema.required({
  accountId: true,
  symbol: true,
  assetClass: true,
  side: true,
  positionEffect: true,
  quantity: true,
  type: true,
  limitPrice: true,
  currency: true,
  timeInForce: true,
  session: true,
  conid: true,
}).refine(
  (v) =>
    v.assetClass !== 'OPTION' ||
    (v.expiration !== undefined &&
      v.right !== undefined &&
      v.strike !== undefined &&
      v.multiplier !== undefined),
);
export const PaperOptionsSchema = z
  .strictObject({
    symbol: OrderFieldsSchema.shape.symbol.unwrap(),
    underlyingConid: z.number().int().positive().safe(),
    month: z.string().regex(/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}$/),
    expiration: z.iso.date().optional(),
    right: z.enum(['CALL', 'PUT']).optional(),
    strike: OrderFieldsSchema.shape.strike.optional(),
  })
  .refine((v) => v.strike === undefined || v.right !== undefined);
export const PaperSessionSchema = z.object({
  accounts: UniqueSessionAccountsSchema,
  selectedAccount: accountIdSchema,
  isPaper: z.boolean(),
});
const paperSearchHit = z.object({
  conid,
  symbol: z.string().min(1),
  description: z.string().optional(),
  companyName: z.string().optional(),
  sections: z.array(z.object({ secType: z.string(), months: z.string().optional() })).optional(),
});

// Gateway can append an issuer group to a stock search. It is not a selectable contract.
const anonymousBondGroup = z.object({
  conid,
  symbol: z.null(),
  description: z.null(),
  companyName: z.null(),
  sections: z.tuple([z.object({ secType: z.literal('BOND'), months: z.never().optional() })]),
});

export const PaperSearchSchema = z
  .array(z.union([paperSearchHit, anonymousBondGroup]))
  .transform((rows, ctx) => {
    const candidates = rows.filter(
      (row): row is z.infer<typeof paperSearchHit> => row.symbol !== null,
    );
    const ids = new Set(candidates.map((row) => String(row.conid)));
    if (rows.some((row) => row.symbol === null && ids.has(String(row.conid)))) {
      ctx.addIssue({
        code: 'custom',
        message: 'A bond group collides with a contract identifier.',
      });
      return z.NEVER;
    }
    return candidates;
  });
export const PaperStrikesSchema = z
  .object({
    call: z.array(number.positive()).optional(),
    put: z.array(number.positive()).optional(),
  })
  .refine((v) => v.call !== undefined || v.put !== undefined);
export const PaperOptionsResultSchema = z.array(
  z.object({
    conid,
    symbol: z.string(),
    secType: z.string(),
    maturityDate: z.string(),
    right: z.string(),
    strike: scalar,
    multiplier: scalar,
    currency: z.string(),
    tradingClass: z.string().optional(),
  }),
);
export const PaperInstrumentSchema = z
  .object({
    con_id: conid,
    symbol: z.string(),
    currency: z.string(),
    instrument_type: z.string(),
    local_symbol: z.string().optional(),
    // IBKR explicitly reports null for some stock contracts. Never use it as an option multiplier.
    multiplier: scalar.nullish(),
    company_name: z.string().optional(),
  })
  .refine((instrument) => instrument.multiplier !== null || instrument.instrument_type === 'STK');
export const PaperPortfolioAccountsSchema = z.array(
  z.object({ accountId: z.string().optional(), id: z.string().optional() }),
);
export const PaperPositionsSchema = z.array(
  z.object({ acctId: z.string().optional(), conid, position: scalar }),
);
// Keep secondary observations until identity and quantity checks finish.
// None of these fields supplies a missing required field or grants an action.
export const paperObservationAliases = {
  accountId: scalar.nullish(),
  accountCode: scalar.nullish(),
  order_clearing_account: scalar.nullish(),
  account_id: scalar.nullish(),
  acctId: scalar.nullish(),
  acct: scalar.nullish(),
  acctcode: scalar.nullish(),
  orderId: scalar.nullish(),
  order_id: scalar.nullish(),
  order_ref: scalar.nullish(),
  orderRef: scalar.nullish(),
  clientOrderId: scalar.nullish(),
  local_order_id: scalar.nullish(),
  cOID: scalar.nullish(),
  instrumentId: scalar.nullish(),
  conidex: scalar.nullish(),
  conidEx: scalar.nullish(),
  ticker: scalar.nullish(),
  symbol: scalar.nullish(),
  sec_type: scalar.nullish(),
  secType: scalar.nullish(),
  cashCcy: scalar.nullish(),
  currency: scalar.nullish(),
  totalSize: scalar.nullish(),
  total_size: scalar.nullish(),
  quantity: scalar.nullish(),
  filledQuantity: scalar.nullish(),
  filled: scalar.nullish(),
  cum_fill: scalar.nullish(),
  remainingQuantity: scalar.nullish(),
  remaining: scalar.nullish(),
  status: scalar.nullish(),
  order_status: scalar.nullish(),
  orderType: scalar.nullish(),
  order_type: scalar.nullish(),
  timeInForce: scalar.nullish(),
  tif: scalar.nullish(),
  price: scalar.nullish(),
  limitPrice: scalar.nullish(),
  limit_price: scalar.nullish(),
};
export const PaperOrdersSchema = z.object({
  snapshot: z.boolean().optional(),
  orders: z
    .array(
      z.object({
        ...paperObservationAliases,
        account: z.string().optional(),
        acct: z.string().optional(),
        accountId: z.string().optional(),
        conid: conid.optional(),
        status: z.string().optional(),
        side: z.string().optional(),
        timeInForce: z.string().max(32).nullish(),
        totalSize: scalar.optional(),
        orderId: scalar.optional(),
        order_ref: z.string().optional(),
        filledQuantity: scalar.nullable().optional(),
        remainingQuantity: scalar.nullable().optional(),
        avgPrice: scalar.nullable().optional(),
      }),
    )
    .max(999), // Live Orders returns at most 1000 rows, even when more may exist.
});
// Only the readback fields needed to explain Inactive. No vendor prose leaves the gateway.
const observedQuantity = z
  .union([number, z.string().max(24)])
  .transform(String)
  .pipe(z.string().regex(/^\d{1,16}(?:\.\d{1,6})?$/));
export const PaperInactiveDetailSchema = z.object({
  ...paperObservationAliases,
  account: PaperAccountSchema,
  order_id: PaperOrderIdSchema,
  conid,
  sec_type: z.enum(['STK', 'OPT']),
  symbol: z.string().min(1).max(64),
  order_type: z.enum(['LIMIT', 'LMT', 'Limit']),
  order_status: z.literal('Inactive'),
  tif: z.enum(['DAY', 'GTC', 'CLOSE']).nullish(),
  total_size: observedQuantity,
  size: observedQuantity,
  cum_fill: observedQuantity,
  side: z.enum(['BUY', 'SELL', 'B', 'S']),
  currency: z.literal('USD'),
  cannot_cancel_order: z.boolean().nullish(),
  order_status_description: z.string().max(1000).nullish(),
});
export const PaperSeparateStatusSchema = PaperInactiveDetailSchema.extend({
  order_status: LookupStatusSchema,
  order_ref: ClientOrderIdSchema.nullish(),
  accountId: PaperAccountSchema.nullish(),
  acctId: PaperAccountSchema.nullish(),
  acct: PaperAccountSchema.nullish(),
});
export const PaperQuotesSchema = z.array(
  z.object({
    conid,
    '31': scalar.optional(),
    '84': scalar.optional(),
    '86': scalar.optional(),
    '6509': scalar.optional(),
    _updated: scalar.optional(),
  }),
);
export const PaperWhatIfSchema = z.object({
  error: z.json().optional(),
  amount: z.record(z.string(), z.json()).optional(),
  initial: z.json().optional(),
  maintenance: z.json().optional(),
  equity: z.json().optional(),
  position: z.json().optional(),
  warn: z.string().max(100000).optional(),
});
export const PaperPayloadSchema = z
  .strictObject({
    acctId: PaperAccountSchema,
    conid: z.number().int().positive().max(1e12),
    secType: z.string().regex(/^[1-9]\d*:(STK|OPT)$/),
    cOID: ClientOrderIdSchema,
    orderType: z.literal('LMT'),
    side: z.enum(['BUY', 'SELL']),
    tif: z.enum(['DAY', 'GTC']),
    quantity: z.number().int().positive().max(1000000),
    price: number.positive(),
    outsideRTH: z.literal(false),
  })
  .refine((v) => Number(v.secType.split(':')[0]) === v.conid);
export type PaperOrder = z.infer<typeof PaperOrderSchema>;
export type PaperOptions = z.infer<typeof PaperOptionsSchema>;
export type PaperPosition = z.infer<typeof PaperPositionsSchema>[number];

// A warning, a rejection, and an acknowledgment are mutually exclusive for one order.
const brokerNotice = z
  .string()
  .min(1)
  .max(4000)
  .refine((value) => value.trim().length > 0);
const submittedIdentity = {
  local_order_id: ClientOrderIdSchema.optional(),
  order_ref: ClientOrderIdSchema.optional(),
  cOID: ClientOrderIdSchema.optional(),
  account: PaperAccountSchema.optional(),
  accountId: PaperAccountSchema.optional(),
  acctId: PaperAccountSchema.optional(),
  acct: PaperAccountSchema.optional(),
  conid: conid.optional(),
};
const submissionError = z.strictObject({ error: brokerNotice });
const submissionWarning = z.strictObject({
  ...submittedIdentity,
  id: PaperReplyIdSchema,
  message: z.array(brokerNotice).min(1).max(10),
  isSuppressed: z.literal(false).optional(),
  messageIds: z.array(z.string().min(1).max(120)).max(10).optional(),
});
const submissionAcknowledgment = z.strictObject({
  ...submittedIdentity,
  order_id: PaperOrderIdSchema,
  order_status: z.enum([
    'PendingSubmit',
    'PreSubmitted',
    'Submitted',
    'PartiallyFilled',
    'Filled',
    'Inactive',
    'PendingCancel',
    'PreCancelled',
    'Cancelled',
    'Canceled',
    'Rejected',
    'Expired',
  ]),
  encrypt_message: z.string().max(20).optional(),
  warning_message: brokerNotice.optional(),
  text: brokerNotice.optional(),
});
export const PaperSubmissionResponseSchema = z
  .union([
    submissionError,
    z.tuple([z.union([submissionError, submissionWarning, submissionAcknowledgment])]),
  ])
  .transform((v) => (Array.isArray(v) ? v[0] : v));
export const PaperDeclineResponseSchema = z.tuple([]);
export const PaperCancellationResponseSchema = z
  .strictObject({
    msg: z
      .string()
      .trim()
      .regex(/^(?:Request was )?submitted[.!]?$/i)
      .optional(),
    accepted: z.literal(true).optional(),
    order_id: PaperOrderIdSchema.optional(),
    account: PaperAccountSchema.nullish(),
    conid: z.union([conid, z.literal(-1)]).optional(),
  })
  .refine((v) => v.msg !== undefined || v.accepted === true || v.order_id !== undefined);
