import { z } from 'zod';
import { IbkrPaperAccountIdSchema } from './account-id.ts';

const cents = z.number().int().safe();
const position = z
  .strictObject({
    symbol: z.string().min(1).max(48),
    asset: z.enum(['STK', 'OPT']),
    quantityE8: z.string().regex(/^-?[1-9]\d{0,23}$/),
    marketValueCents: cents,
  })
  .refine((p) =>
    p.asset === 'OPT'
      ? /^[A-Z]{1,6}\d{6}[CP]\d{8}$/.test(p.symbol) && p.quantityE8.endsWith('00000000')
      : /^[A-Z][A-Z0-9.-]{0,22}$/.test(p.symbol),
  );
export const PaperCloseDaySchema = z
  .strictObject({
    date: z.iso.date(),
    cashCents: cents,
    netDepositsCents: cents.optional(),
    valueCents: cents.nonnegative(),
    positions: z.array(position).max(2000).nullable(),
  })
  .refine((day) => {
    if (!day.positions) return true;
    if (!Number.isSafeInteger(day.cashCents) || !Number.isSafeInteger(day.valueCents)) return false;
    let total = BigInt(day.cashCents);
    const seen = new Set<string>();
    for (const item of day.positions) {
      const key = item.asset + '/' + item.symbol;
      if (
        seen.has(key) ||
        !Number.isSafeInteger(item.marketValueCents) ||
        (item.marketValueCents !== 0 &&
          item.quantityE8.startsWith('-') !== item.marketValueCents < 0)
      )
        return false;
      seen.add(key);
      total += BigInt(item.marketValueCents);
    }
    return total === BigInt(day.valueCents);
  });
const ordered = (days: readonly { date: string }[]): boolean =>
  days.every((day, i) => !i || day.date > (days[i - 1]?.date ?? ''));
const selection = {
  accountId: IbkrPaperAccountIdSchema,
  selectionRevision: z.number().int().positive().safe(),
};
export const PaperCloseRequestSchema = z.strictObject({
  ...selection,
  dedicatedAccountConfirmed: z.literal(true),
  days: z
    .array(PaperCloseDaySchema)
    .min(1)
    .max(366)
    .refine(ordered)
    .refine((days) => days.reduce((n, d) => n + (d.positions?.length ?? 0), 0) <= 5000),
});
export const PaperCloseResultSchema = z
  .strictObject({
    ...selection,
    basis: z.literal('USER_SELECTED_STATEMENTS'),
    expected: z.number().int().min(2).max(10000),
    days: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          issues: z
            .array(
              z.enum([
                'CASH',
                'NAV',
                'NO_POSITIONS',
                'INSTRUMENT',
                'QUANTITY',
                'MARK',
                'NET_DEPOSITS',
              ]),
            )
            .max(7)
            .refine(
              (x) =>
                new Set(x).size === x.length &&
                (!x.includes('NO_POSITIONS') ||
                  !x.some((k) => ['INSTRUMENT', 'QUANTITY', 'MARK'].includes(k))),
            ),
        }),
      )
      .min(1)
      .max(366)
      .refine(ordered),
    performance: z
      .strictObject({
        basis: z.enum(['CLOSE_TO_CLOSE', 'CASH_FLOW_ADJUSTED']),
        totalReturn: z.number().finite().min(-1),
        maxDrawdown: z.number().finite().min(0).max(1),
      })
      .nullable(),
  })
  .refine(
    (x) =>
      x.days.length <= x.expected &&
      (!x.performance ||
        (x.days.length === x.expected && x.days.every((d) => !d.issues.includes('NET_DEPOSITS')))),
  );
export type PaperCloseDay = z.infer<typeof PaperCloseDaySchema>;
export type PaperCloseRequest = z.infer<typeof PaperCloseRequestSchema>;
export type PaperCloseResult = z.infer<typeof PaperCloseResultSchema>;
