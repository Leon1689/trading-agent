import { z } from 'zod';
const decimal = z.string().regex(/^-?\d{1,14}(?:\.\d{1,8})?$/);
const resultDecimal = z.string().regex(/^-?\d{1,20}(?:\.\d{1,8})?$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const reference = z.string().trim().min(1).max(300);
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => !/\.\d{4}/.test(value),
    'Cash reconciliation supports millisecond precision at most.',
  );
export const CashMovementSchema = z.strictObject({
  eventId: z.string().trim().min(1).max(160),
  accountId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
  currency,
  at: instant,
  netAmount: decimal,
  kind: z.enum([
    'TRADE',
    'DEPOSIT',
    'WITHDRAWAL',
    'DIVIDEND',
    'INTEREST',
    'FEE',
    'TAX',
    'FX_LEG',
    'CORPORATE_ACTION',
    'OTHER',
  ]),
  sourceRef: reference,
});
export const CashEvidenceSchema = z.strictObject({
  currency,
  opening: z.strictObject({
    balance: decimal,
    asOf: instant,
    sourceRef: reference,
  }),
  basis: z.literal('SEPARATELY_BOOKED_NET_CASH_MOVEMENTS'),
  declaredComplete: z.boolean(),
  events: z.array(CashMovementSchema).max(2000),
});
export const CashEvidenceListSchema = z
  .array(CashEvidenceSchema)
  .max(20)
  .refine(
    (rows) => new Set(rows.map((row) => row.currency)).size === rows.length,
    'Each currency has one explicit opening balance.',
  );
export const CashReconciliationRowSchema = z.strictObject({
  currency,
  status: z.enum(['MATCH_DECLARED', 'DIFFERENCE_DECLARED', 'UNVERIFIED', 'UNRESOLVED']),
  authority: z.literal('USER_DECLARED_EVIDENCE'),
  basis: CashEvidenceSchema.shape.basis,
  opening: CashEvidenceSchema.shape.opening,
  closingAt: z.string().nullable(),
  declaredComplete: z.boolean(),
  observedCash: resultDecimal.nullable(),
  netMovements: resultDecimal.nullable(),
  expectedCash: resultDecimal.nullable(),
  difference: resultDecimal.nullable(),
  inputCount: z.number().int().nonnegative(),
  uniqueCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  issues: z.array(z.string()),
  events: z
    .array(
      CashMovementSchema.extend({
        occurrences: z.number().int().positive(),
        observations: z.array(CashMovementSchema).min(1).max(2000),
        status: z.enum(['INCLUDED', 'UNRESOLVED']),
        issues: z.array(z.string()),
      }),
    )
    .max(2000),
});
export type CashEvidenceInput = z.infer<typeof CashEvidenceSchema>;
