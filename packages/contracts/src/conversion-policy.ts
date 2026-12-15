import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
export const FxTargetSchema = z.enum(['EUR', 'GBP', 'AUD', 'NZD']);
export const FxMinorSchema = z.string().regex(/^(?:0|[1-9]\d{0,12})$/);
export const FxDebitSchema = z.string().regex(/^[1-9]\d{0,12}$/);
export const ConversionLimitSchema = z
  .strictObject({
    accountId: IbkrPaperAccountIdSchema,
    source: z.literal('USD'),
    targets: z
      .array(FxTargetSchema)
      .min(1)
      .max(4)
      .refine((x) => new Set(x).size === x.length),
    maxDailyDebitMinor: FxDebitSchema,
    feeReserveMinor: FxMinorSchema,
    keepCashMinor: FxMinorSchema,
  })
  .refine((x) => Number(x.maxDailyDebitMinor) > Number(x.feeReserveMinor));
export const ConversionLimitsSchema = z
  .array(ConversionLimitSchema)
  .max(1000)
  .refine((x) => new Set(x.map((y) => y.accountId)).size === x.length);
export type ConversionLimit = z.infer<typeof ConversionLimitSchema>;
export type FxTarget = z.infer<typeof FxTargetSchema>;
