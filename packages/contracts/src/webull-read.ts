import { z } from 'zod';
export const WebullAccountIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,31}$/);
export const WebullEnvironmentSchema = z.enum(['PRODUCTION', 'SANDBOX']);
export const WebullReadPathSchema = z.enum([
  '/trading/accounts/list',
  '/trading/assets/positions/list',
  '/trading/assets/balances/get',
]);
/** Exact bounded expansion of provider decimal strings, including documented exponent notation. */
function normalizeDecimal(value: string): string | null {
  const match = value.match(/^(-?)(0|[1-9]\d{0,31})(?:\.(\d{1,24}))?(?:[Ee]([+-]?\d{1,2}))?$/);
  if (!match) return null;
  const fraction = match[3] ?? '';
  const exponent = Number(match[4] ?? '0');
  const digits = match[2]! + fraction;
  const point = match[2]!.length + exponent;
  const expanded =
    point <= 0
      ? '0.' + '0'.repeat(-point) + digits
      : point >= digits.length
        ? digits + '0'.repeat(point - digits.length)
        : digits.slice(0, point) + '.' + digits.slice(point);
  const [whole, decimals] = expanded.split('.');
  const integer = whole!.replace(/^0+(?=\d)/, '');
  const tail = (decimals ?? '').replace(/0+$/, '');
  if (integer.length > 32 || tail.length > 24) return null;
  const zero = integer === '0' && tail === '';
  return (zero ? '' : match[1]) + integer + (tail ? '.' + tail : '');
}
const optionalDecimal = z
  .union([z.string().max(80), z.null()])
  .optional()
  .transform((value, context): string | null => {
    if (value === undefined || value === null || value === '') return null;
    const result = normalizeDecimal(value);
    if (result === null) {
      context.addIssue({ code: 'custom', message: 'Invalid or oversized provider decimal' });
      return z.NEVER;
    }
    return result;
  });
const currency = z.string().regex(/^[A-Z]{3}$/);
const identity = z.string().regex(/^[A-Za-z0-9._-]{1,120}$/);
export const WebullAccountsSourceSchema = z
  .array(
    z.object({
      account_id: WebullAccountIdSchema,
      account_type: z.string().min(1).max(80),
      account_label: z.string().max(120).optional(),
      account_class: z.string().max(80).optional(),
    }),
  )
  .max(1000);
export const WebullPositionsSourceSchema = z
  .array(
    z.object({
      position_id: identity,
      currency,
      quantity: optionalDecimal,
      symbol: z.string().regex(/^[A-Za-z0-9 ._/-]{1,120}$/),
      instrument_type: z.string().min(1).max(40),
      option_strategy: z.string().max(80).optional(),
      last_price: optionalDecimal,
      cost_price: optionalDecimal,
      unrealized_profit_loss: optionalDecimal,
      event_outcome: z.string().max(40).optional(),
      legs: z
        .array(
          z.object({
            leg_id: identity,
            symbol: z.string().min(1).max(120),
            quantity: optionalDecimal,
            option_type: z.string().max(40).optional(),
            option_expire_date: z.string().max(30).optional(),
            option_exercise_price: optionalDecimal,
            option_contract_multiplier: optionalDecimal,
            option_contract_deliverable: optionalDecimal,
          }),
        )
        .max(100)
        .optional(),
    }),
  )
  .max(10000);
const cashFields = {
  cash_balance: optionalDecimal,
  settled_cash: optionalDecimal,
  unsettled_cash: optionalDecimal,
  frozen_amount: optionalDecimal,
  held_amount: optionalDecimal,
  buying_power: optionalDecimal,
  market_value: optionalDecimal,
  unrealized_profit_loss: optionalDecimal,
  day_profit_loss: optionalDecimal,
};
export const WebullBalanceSourceSchema = z.object({
  total_asset_currency: currency,
  total_cash_balance: optionalDecimal,
  total_market_value: optionalDecimal,
  total_net_liquidation_value: optionalDecimal,
  total_day_profit_loss: optionalDecimal,
  total_unrealized_profit_loss: optionalDecimal,
  account_currency_assets: z.array(z.object({ currency, ...cashFields })).max(100),
});
