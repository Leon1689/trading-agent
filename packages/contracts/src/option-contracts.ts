import { z } from 'zod';

const conid = z.number().int().positive().safe();
const symbol = z.string().regex(/^[A-Z][A-Z0-9.\-]{0,23}$/);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  );
const strike = z
  .string()
  .regex(/^\d+(?:\.\d{1,4})?$/)
  .refine((value) => Number(value) > 0 && Number.isFinite(Number(value)));
export const OptionContractQuerySchema = z.strictObject({
  symbol,
  expiration: date,
  right: z.enum(['CALL', 'PUT']),
  strike,
  underlyingConid: conid.optional(),
});
export const UnderlyingCandidateSchema = z.strictObject({
  conid,
  symbol,
  description: z.string().nullable(),
});
export const OptionContractCandidateSchema = z.strictObject({
  conid,
  symbol,
  expiration: date,
  right: z.enum(['CALL', 'PUT']),
  strike,
  multiplier: z.number().int().positive().safe().nullable(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  tradingClass: z.string().nullable(),
});
export const OptionContractCandidatesSchema = z.strictObject({
  kind: z.literal('OPTION'),
  query: OptionContractQuerySchema.omit({ underlyingConid: true }).extend({
    underlyingConid: conid.nullable(),
  }),
  underlyings: z.array(UnderlyingCandidateSchema).max(100),
  contracts: z.array(OptionContractCandidateSchema).max(2000),
  filteredCount: z.number().int().nonnegative(),
  source: z.literal('IBKR'),
  receivedAt: z.iso.datetime(),
  selectionRequired: z.literal(true),
});
