import { z } from 'zod';
const decimal = z.string().regex(/^-?(?:0|[1-9]\d{0,31})(?:\.\d{1,24})?$/);
const optionalDecimal = z.union([decimal, z.literal(''), z.null()]).optional();
export const MoomooAccountIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,19}$/)
  .refine((value) => /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= 18446744073709551615n);
export const MoomooAccountsSourceSchema = z.object({
  s: z.literal('ok'),
  d: z.object({
    accounts: z
      .array(
        z.object({
          account_id: MoomooAccountIdSchema,
          security_firm: z.string().min(1).max(80),
          acc_type: z.string().min(1).max(80),
          enable_market: z.array(z.number().int().nonnegative()).max(100),
          sub_accounts: z
            .array(z.object({ sub_acc_id: z.string().max(80), sub_acc_type: z.string().max(80) }))
            .max(100)
            .optional(),
        }),
      )
      .max(1000),
  }),
});
export const MoomooPositionsSourceSchema = z.object({
  s: z.literal('ok'),
  d: z
    .array(
      z.object({
        code: z.string().regex(/^[A-Za-z0-9._-]{1,80}$/),
        position_id: z.string().max(80).optional(),
        position_side: z.string().min(1).max(30),
        security_type: z.string().min(1).max(40),
        qty: optionalDecimal,
        can_sell_qty: optionalDecimal,
        currency: z.string().regex(/^[A-Z]{3}$/),
        nominal_price: optionalDecimal,
        market_val: optionalDecimal,
        cost_price: optionalDecimal,
        cost_price_valid: z.boolean().optional(),
      }),
    )
    .max(10000),
});
const cashFields = {
  hk_cash: optionalDecimal,
  us_cash: optionalDecimal,
  jp_cash: optionalDecimal,
  cn_cash: optionalDecimal,
  sg_cash: optionalDecimal,
  kr_cash: optionalDecimal,
  my_cash: optionalDecimal,
  au_cash: optionalDecimal,
};
export const MoomooFundsSourceSchema = z.object({
  s: z.literal('ok'),
  d: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    total_assets: optionalDecimal,
    cash: optionalDecimal,
    market_val: optionalDecimal,
    available_funds: optionalDecimal,
    power: optionalDecimal,
    ...cashFields,
  }),
});
