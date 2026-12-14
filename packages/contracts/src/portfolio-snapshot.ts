import { z } from 'zod';

// Validate every row before aggregation. Unknown source metadata remains unchanged.
const amount = z
  .union([
    z.number().finite().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    z
      .string()
      .max(80)
      .regex(/^-?\d{1,40}(?:\.\d{1,28})?$/),
  ])
  .nullable()
  .optional();
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .nullable()
  .optional();
const position = z
  .object({
    instrumentId: z
      .string()
      .min(1)
      .max(160)
      .refine((value) => value.trim() === value),
    symbol: z.string().min(1).max(160).nullable().optional(),
    currency,
    quantity: amount,
    marketValue: amount,
  })
  .catchall(z.json());
const cash = z.object({ currency, cash: amount }).catchall(z.json());

export const PortfolioSnapshotDataSchema = z
  .object({
    accountId: z.string().min(1).max(160),
    positions: z.array(position).max(10000),
    cash: z.array(cash).max(1000).nullable().optional(),
    coverage: z
      .object({ positionsComplete: z.boolean().optional() })
      .catchall(z.json())
      .nullable()
      .optional(),
  })
  .catchall(z.json());
