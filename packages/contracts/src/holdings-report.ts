import { z } from 'zod';
import { accountIdSchema, holdingsReportRecordSchema } from './accounts.ts';
import { ApiScopesSchema } from './api.ts';
export const HoldingsReportReadSchema = z.strictObject({
  accountId: accountIdSchema,
  allowedScopes: ApiScopesSchema,
});
export const HoldingsReportSchema = holdingsReportRecordSchema;
export type HoldingsReportRead = z.infer<typeof HoldingsReportReadSchema>;
