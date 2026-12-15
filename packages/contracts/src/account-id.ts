import { z } from 'zod';
export const accountIdSchema = z.string().regex(/^[A-Za-z0-9-]{1,40}$/);
export const UniqueSessionAccountsSchema = z
  .array(accountIdSchema)
  .min(1)
  .max(10000)
  .refine((ids) => new Set(ids).size === ids.length);

/** IBKR PAPER identifiers seen in the Gateway. A matching shape is never an authorization.
 * Account membership, selection, isPaper and human approval are independent checks.
 */
export const ibkrPaperAccountPattern = 'DU(?:[0-9]{1,18}|T[0-9]{6})';
const paperAccountId = new RegExp('^' + ibkrPaperAccountPattern + '$');
export const IbkrPaperAccountIdSchema = z.string().regex(paperAccountId);
export function isIbkrPaperAccountId(value: unknown): value is string {
  return typeof value === 'string' && paperAccountId.test(value);
}
