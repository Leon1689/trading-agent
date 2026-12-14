import { z } from 'zod';
const accountId = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,40}$/)
  .nullable()
  .optional();
const money = z
  .union([z.string().regex(/^-?\d{1,32}(?:\.\d{1,30})?$/), z.number().finite()])
  .nullish();
const currency = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .nullish();
export const BrokerAccountsSourceSchema = z
  .array(
    z
      .object({ id: accountId, accountId, currency, type: z.string().max(100).nullish() })
      .catchall(z.json())
      .refine((v) => !!(v.id || v.accountId) && (!v.id || !v.accountId || v.id === v.accountId)),
  )
  .max(1000)
  .refine((items) => new Set(items.map((v) => v.id ?? v.accountId)).size === items.length);
const summaryAmount = z
  .object({
    amount: money,
    // Summary placeholders have no denomination. The activity projection withholds their amounts.
    currency: z.union([currency, z.literal('BASE'), z.literal('')]),
    isNull: z.boolean().nullish(),
    isNone: z.boolean().nullish(),
    timestamp: z.union([z.number().safe(), z.string().max(80)]).nullish(),
  })
  .catchall(z.json())
  .nullish();
export const BrokerSummarySourceSchema = z
  .object({
    availablefunds: summaryAmount,
    buyingpower: summaryAmount,
    accountcode: z.object({ value: accountId }).catchall(z.json()).nullable().optional(),
  })
  .catchall(z.json());
export const BrokerCashSourceSchema = z.record(
  z.string().regex(/^(?:[A-Z]{3}|BASE)$/),
  z
    .object({
      acctcode: accountId,
      currency: z
        .string()
        .regex(/^(?:[A-Z]{3}|BASE)$/)
        .nullish(),
      cashbalance: money,
      netliquidationvalue: money,
      settledcash: money,
    })
    .catchall(z.json()),
);
export const BrokerPositionSourceSchema = z.array(
  z
    .object({
      acctId: accountId,
      currency,
      position: money,
      avgCost: money,
      avgPrice: money,
      mktPrice: money,
      mktValue: money,
      multiplier: money,
      strike: money,
      ticker: z.string().min(1).max(150).nullish(),
    })
    .catchall(z.json()),
);
