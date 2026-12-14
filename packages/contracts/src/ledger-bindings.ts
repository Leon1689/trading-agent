import { z } from 'zod';
import { LedgerOpeningCoverageSchema, LedgerOpeningAuditSchema } from './options-ledger.ts';

const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/);
const revision = z.number().int().nonnegative();
const accountId = z.string().regex(/^[A-Za-z0-9-]{1,40}$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const decimal = z
  .string()
  .max(64)
  .regex(/^-?\d+(?:\.\d{1,8})?$/);
const nonnegativeDecimal = z
  .string()
  .max(64)
  .regex(/^\d+(?:\.\d{1,8})?$/);
export const BindLedgerAccountSchema = z.strictObject({
  symbol,
  ledgerRevision: revision,
  expectedBindingRevision: revision,
  accountId,
  currency,
});
export const UnbindLedgerAccountSchema = z.strictObject({
  symbol,
  ledgerRevision: revision,
  expectedBindingRevision: revision,
});
const rowFields = {
  symbol,
  shares: nonnegativeDecimal.nullable(),
  nominalCost: decimal.nullable(),
  netPremium: decimal,
  positionKnown: z.boolean(),
  openingCoverage: LedgerOpeningCoverageSchema.nullable().optional(),
  openingCoverageAudit: LedgerOpeningAuditSchema.optional(),
};
const ledgerRow = z
  .strictObject(rowFields)
  .refine(
    (row) => !row.positionKnown || (row.shares !== null && row.nominalCost !== null),
    'Known positions require shares and nominal cost',
  );
export const LedgerBindingSnapshotSchema = z.strictObject({
  revision,
  rows: z
    .array(ledgerRow)
    .refine(
      (rows) => new Set(rows.map((row) => row.symbol)).size === rows.length,
      'Duplicate ledger symbols',
    ),
});
/** Legacy metadata remains readable and is never rewritten by validation. */
export const LedgerAccountBindingSchema = z
  .object({
    symbol,
    revision: revision.min(1),
    authority: z.literal('HUMAN_UI'),
    status: z.enum(['BOUND', 'UNBOUND']).default('BOUND'),
    ledgerRevision: revision,
    accountId: accountId.nullable(),
    currency: currency.nullable(),
    updatedAt: z.string().optional(),
    id: symbol.optional(),
  })
  .passthrough()
  .refine(
    (value) => value.id === undefined || value.id === value.symbol,
    'Stored binding identity does not match its symbol',
  )
  .refine(
    (value) =>
      value.status === 'BOUND'
        ? value.accountId !== null && value.currency !== null
        : value.accountId === null && value.currency === null,
    'Bound records require account and currency; unbound tombstones must clear both',
  );
export function ledgerAccountBindingForSymbol(
  expectedSymbol: string,
): z.ZodType<z.infer<typeof LedgerAccountBindingSchema>> {
  return LedgerAccountBindingSchema.refine(
    (record) => record.symbol === expectedSymbol,
    'Binding does not match the requested symbol',
  );
}
const bindingFields = {
  ...rowFields,
  bindingRevision: revision,
  binding: z
    .strictObject({
      accountId,
      currency,
      ledgerRevision: revision,
      bindingRevision: revision.min(1),
      authority: z.literal('HUMAN_UI'),
    })
    .nullable(),
  status: z.enum(['BOUND', 'UNBOUND', 'STALE']),
};
const bindingRowBase = z.strictObject(bindingFields);
type BindingRow = z.infer<typeof bindingRowBase>;
function consistentBinding(row: BindingRow): boolean {
  if (row.positionKnown && (row.shares === null || row.nominalCost === null)) return false;
  return row.status === 'UNBOUND'
    ? row.binding === null
    : row.binding !== null && row.binding.bindingRevision === row.bindingRevision;
}
function consistentRevision(row: BindingRow, ledgerRevision: number): boolean {
  if (row.status === 'UNBOUND') return true;
  return row.status === 'BOUND'
    ? row.binding?.ledgerRevision === ledgerRevision
    : row.binding?.ledgerRevision !== ledgerRevision;
}
export const LedgerBindingRowSchema = bindingRowBase.refine(
  consistentBinding,
  'Binding state and identity are inconsistent',
);
export const LedgerBindingReportSchema = z
  .strictObject({
    ledgerRevision: revision,
    allowedAccountIds: z
      .array(accountId)
      .refine((ids) => new Set(ids).size === ids.length, 'Duplicate allowed accounts'),
    rows: z.array(LedgerBindingRowSchema),
  })
  .refine(
    (report) =>
      new Set(report.rows.map((row) => row.symbol)).size === report.rows.length &&
      report.rows.every((row) => consistentRevision(row, report.ledgerRevision)),
    'Ledger revision or symbol identity is inconsistent',
  );
export const LedgerBindingResultSchema = z
  .strictObject({
    ...bindingFields,
    ledgerRevision: revision,
  })
  .refine(
    (row) => consistentBinding(row) && consistentRevision(row, row.ledgerRevision),
    'Binding result is inconsistent',
  );
export type LedgerBindingReport = z.infer<typeof LedgerBindingReportSchema>;
export type LedgerBindingResult = z.infer<typeof LedgerBindingResultSchema>;
export type LedgerBindingRow = z.infer<typeof LedgerBindingRowSchema>;
