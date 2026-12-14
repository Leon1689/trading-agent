import { z } from 'zod';
const amount = z.string().regex(/^\d{1,12}\.\d{2}$/);
const common = {
  type: z.literal('RESEARCH_ALLOCATION'),
  quantum: z.literal('0.01'),
  orderSubmitted: z.literal(false),
};
export const ResearchAllocationSchema = z.discriminatedUnion('status', [
  z.strictObject({
    ...common,
    status: z.literal('NEEDS_INPUT'),
    issues: z.array(z.strictObject({ field: z.string(), message: z.string() })).min(1),
    rows: z.tuple([]),
  }),
  z
    .strictObject({
      ...common,
      status: z.literal('READY'),
      issues: z.tuple([]),
      currency: z.string().regex(/^[A-Z]{3}$/),
      budget: amount,
      total: amount,
      rounding: z.literal('LARGEST_REMAINDER_SYMBOL_ASC'),
      rows: z
        .array(
          z.strictObject({
            symbol: z.string().regex(/^[A-Z0-9.\-]{1,24}$/),
            weight: z.number().finite().positive().max(1),
            amount,
          }),
        )
        .min(1)
        .max(30),
    })
    .superRefine((value, context) => {
      if (
        ![value.budget, value.total, ...value.rows.map((row) => row.amount)].every((text) =>
          /^\d{1,12}\.\d{2}$/.test(text),
        )
      )
        return;
      const units = (text: string): bigint => BigInt(text.replace('.', ''));
      if (
        units(value.budget) <= 0n ||
        new Set(value.rows.map((row) => row.symbol)).size !== value.rows.length ||
        value.total !== value.budget ||
        value.rows.reduce((sum, row) => sum + units(row.amount), 0n) !== units(value.budget) ||
        Math.abs(value.rows.reduce((sum, row) => sum + row.weight, 0) - 1) > 1e-9
      ) {
        context.addIssue({
          code: 'custom',
          message: 'Allocation identities, weights or totals are inconsistent.',
        });
      }
    }),
]);
