import { z } from 'zod';

const amount = z.string().regex(/^\d{1,18}(?:\.\d{1,8})?$/);
const units = (value: string): bigint => {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, '0'));
};
// A projection from the existing currency DTO. Extra cash/valuation fields are not interpreted.
export const PortfolioConcentrationSchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    complete: z.boolean(),
    grossPositionValue: amount.nullable(),
    concentration: z
      .array(
        z.strictObject({
          symbol: z.string().min(1).max(160),
          grossValue: amount,
          weightOfGrossPositions: z.number().finite().min(0).max(1).nullable(),
        }),
      )
      .max(20000),
  })
  .superRefine((value, context) => {
    const fail = (message: string): void => {
      context.addIssue({ code: 'custom', message });
    };
    if (new Set(value.concentration.map((row) => row.symbol)).size !== value.concentration.length)
      fail('Duplicate concentration group');
    if (!value.complete) return;
    if (value.grossPositionValue === null) {
      fail('Complete concentration requires a denominator');
      return;
    }
    const gross = units(value.grossPositionValue);
    if (value.concentration.reduce((sum, row) => sum + units(row.grossValue), 0n) !== gross)
      fail('Concentration amounts do not match the denominator');
    for (const row of value.concentration) {
      if (
        gross === 0n
          ? row.weightOfGrossPositions !== null
          : row.weightOfGrossPositions === null ||
            Math.abs(row.weightOfGrossPositions - Number(units(row.grossValue)) / Number(gross)) >
              1e-9
      )
        fail('Concentration percentage does not match the amounts');
    }
  });
