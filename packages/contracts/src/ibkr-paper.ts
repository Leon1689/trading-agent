import { z } from 'zod';
import { accountIdSchema, UniqueSessionAccountsSchema } from './account-id.ts';
import { OrderFieldsSchema } from './orders.ts';
const number = z.number().finite();
const scalar = z.union([z.string().max(4000), number]);
const conid = z.union([z.number().int().positive().safe(), z.string().regex(/^[1-9]\d{0,14}$/)]);
export const PaperAccountSchema = z.string().regex(/^DU\d{1,18}$/);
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
/** Supplemental aliases can disprove ownership, never replace an endpoint's required ID. */
export const PaperOwnerSchema = z.object({
  account: accountIdSchema.optional(),
  acct: accountIdSchema.optional(),
  accountId: accountIdSchema.optional(),
  acctId: accountIdSchema.optional(),
  accountCode: accountIdSchema.optional(),
  acctcode: accountIdSchema.optional(),
  acctCode: accountIdSchema.optional(),
  account_id: accountIdSchema.optional(),
  acct_id: accountIdSchema.optional(),
  accountcode: z
    .union([
      accountIdSchema,
      z.object({ value: accountIdSchema, isNull: z.literal(false).optional() }),
    ])
    .optional(),
});
type PaperOwner = z.infer<typeof PaperOwnerSchema>;
export function paperOwnerMatches(row: PaperOwner, id: string | undefined): boolean {
  const aliases = [
    row.account,
    row.acct,
    row.accountId,
    row.acctId,
    row.accountCode,
    row.acctcode,
    row.acctCode,
    row.account_id,
    row.acct_id,
    typeof row.accountcode === 'object' ? row.accountcode.value : row.accountcode,
  ];
  return id !== undefined && aliases.every((value) => value === undefined || value === id);
}
export function paperOrderAccount(row: PaperOwner): string | undefined {
  const id = row.account ?? row.acct ?? row.accountId;
  return paperOwnerMatches(row, id) ? id : undefined;
}
export const PaperPortfolioAccountSchema = PaperOwnerSchema.extend({
  id: accountIdSchema.optional(),
});
export function portfolioAccountMatches(row: z.infer<typeof PaperPortfolioAccountSchema>): boolean {
  return paperOwnerMatches(row, row.id ?? row.accountId);
}
export const PaperPortfolioAccountsSchema = z
  .array(
    PaperPortfolioAccountSchema.refine(portfolioAccountMatches).transform(
      (row) => row.id ?? row.accountId ?? '',
    ),
  )
  .pipe(UniqueSessionAccountsSchema);
export const PaperSessionSchema = PaperOwnerSchema.extend({
  error: z.literal('').nullish(),
  accounts: UniqueSessionAccountsSchema,
  selectedAccount: accountIdSchema,
  isPaper: z.boolean(),
}).refine((row) => paperOwnerMatches(row, row.selectedAccount));
export const PaperSearchSchema = z.array(
  z.object({
    conid,
    symbol: z.string(),
    description: z.string().optional(),
    companyName: z.string().optional(),
    sections: z.array(z.object({ secType: z.string(), months: z.string().optional() })).optional(),
  }),
);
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
export const PaperInstrumentSchema = z.object({
  con_id: conid,
  symbol: z.string(),
  currency: z.string(),
  instrument_type: z.string(),
  local_symbol: z.string().optional(),
  multiplier: scalar.optional(),
  company_name: z.string().optional(),
});
export const PaperPositionsSchema = z.array(
  PaperOwnerSchema.extend({
    acctId: accountIdSchema,
    conid,
    position: scalar.refine((v) => /^-?\d{1,15}(?:\.\d{1,15})?$/.test(String(v))),
  }).refine((row) => paperOwnerMatches(row, row.acctId)),
);
export const PaperOrderBookSchema = PaperOwnerSchema.extend({
  error: z.literal('').nullish(),
  snapshot: z.literal(true),
});
export const PaperCacheResetSchema = PaperOrderBookSchema.extend({
  snapshot: z.boolean().optional(),
  orders: z.tuple([]),
});
export const PaperOrdersSchema = PaperOrderBookSchema.extend({
  orders: z
    .array(
      PaperOwnerSchema.extend({
        conid: conid.optional(),
        status: z.string().optional(),
        side: z.string().optional(),
        secType: z.string().optional(),
        ticker: z.string().optional(),
        cashCcy: z.string().optional(),
        timeInForce: z.string().optional(),
        tif: z.string().optional(),
        totalSize: scalar.optional(),
        orderId: scalar.optional(),
        order_ref: z.string().optional(),
        filledQuantity: scalar.nullable().optional(),
        remainingQuantity: scalar.nullable().optional(),
        avgPrice: scalar.nullable().optional(),
      }).refine((row) => paperOrderAccount(row) !== undefined),
    )
    .max(999),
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
