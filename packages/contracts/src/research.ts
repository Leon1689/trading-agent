import { z } from 'zod';

const symbol = z.string().regex(/^[A-Z0-9.\-]{1,24}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const compareResearchInputSchema = z
  .object({
    symbols: z.array(symbol).min(1).max(8),
    sections: z.array(z.enum(['quote', 'profile', 'financials', 'analysts', 'news'])),
  })
  .strict();

export const briefResearchInputSchema = z
  .object({
    symbols: z.array(symbol).min(1).max(8),
  })
  .strict();

export const stockResearchInputSchema = z
  .object({
    symbol,
    from: date,
    to: date,
  })
  .strict()
  .refine((input) => input.from <= input.to, {
    message: 'Research start date must not follow its end date.',
  });
