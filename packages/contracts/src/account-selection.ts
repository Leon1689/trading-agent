import { z } from 'zod';
import { accountIdSchema } from './account-id.ts';

export const AccountSelectionSchema = z.strictObject({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  accountId: accountIdSchema.nullable(),
});
export type AccountSelection = z.infer<typeof AccountSelectionSchema>;
export const SelectAccountSchema = AccountSelectionSchema;
/** This projection validates identity only; source/environment are not inferred from IDs. */
export const SelectionAccountsSchema = z.object({
  accounts: z.array(z.object({ accountId: accountIdSchema })).max(1000),
  unavailable: z.object({ code: z.string(), message: z.string() }).nullable(),
});
