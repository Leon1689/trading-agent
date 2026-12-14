import { z } from 'zod';
import {
  AccountComparisonInputSchema,
  AccountComparisonReportSchema,
} from './account-comparison.ts';

const id = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => value.trim() === value);
const code = z.string().regex(/^[A-Z]{3}$/);
const amount = z.string().regex(/^-?\d{1,14}(?:\.\d{1,8})?$/);
const at = z.iso.datetime({ offset: true });
const lot = z.strictObject({
  instrumentId: id,
  symbol: id,
  currency: code,
  assetClass: z.enum(['STOCK', 'ETF']),
  quantity: amount,
  marketValue: amount,
});
const option = lot.extend({
  assetClass: z.literal('OPTION'),
  underlyingSymbol: id,
  expiration: z.iso.date(),
  strike: amount,
  right: z.enum(['CALL', 'PUT']),
  multiplier: z.string().regex(/^[1-9]\d{0,7}$/),
  adjusted: z.literal(false),
  deliverableShares: amount,
});
const statement = z.strictObject({
  id,
  accountId: id,
  custodyAccountId: id,
  source: id,
  asOf: at,
  receivedAt: at,
  environment: z.enum(['PAPER', 'LIVE', 'LOCAL_SIM']),
  positions: z.array(z.union([lot, option])).max(2000),
  cash: z
    .array(z.strictObject({ currency: code, cash: amount }))
    .min(1)
    .max(200),
});
const entries = z
  .array(statement)
  .min(2)
  .max(20)
  .refine((rows) => new Set(rows.map((row) => row.accountId)).size === rows.length);
export const StatementMaterialSchema = z
  .strictObject({
    settings: AccountComparisonInputSchema.refine((input) => input.previousSnapshots === undefined),
    current: entries,
    previous: entries.optional(),
  })
  .refine((value) => {
    const rows = [...value.current, ...(value.previous ?? [])];
    const accounts = new Set(value.current.map((row) => row.accountId));
    return (
      new Set(rows.map((row) => row.id)).size === rows.length &&
      (!value.previous ||
        (value.previous.length === value.current.length &&
          value.previous.every((row) => accounts.has(row.accountId)))) &&
      value.settings.identities.every((row) => accounts.has(row.accountId))
    );
  });
export const StatementComparisonRequestSchema = z.strictObject({
  material: StatementMaterialSchema,
  completeAtStatedTimes: z.literal(true),
  allowedScopes: z
    .array(z.enum(['portfolio', 'compute']))
    .length(2)
    .refine((scopes) => new Set(scopes).size === 2),
});
export const StatementComparisonReportSchema = AccountComparisonReportSchema.refine(
  (report) =>
    report.provenance === 'HUMAN_STATEMENTS_UNVERIFIED' &&
    [report.current, report.previous].every(
      (point) =>
        !point ||
        (point.mode === 'STATEMENT' &&
          point.accounts.every(
            (account) =>
              !!account.custodyAccountId &&
              account.positions.every((row) => row.authority !== 'SNAPSHOT'),
          )),
    ),
);
export type StatementComparisonRequest = z.infer<typeof StatementComparisonRequestSchema>;
export type StatementMaterial = z.infer<typeof StatementMaterialSchema>;
