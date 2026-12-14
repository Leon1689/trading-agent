import { BrokerChecksSchema, checksMatch } from './broker-probe.ts';
import { z } from 'zod';
import { accountIdSchema } from './accounts.ts';
const revision = z.number().int().nonnegative().safe();
const accounts = z
  .array(accountIdSchema)
  .max(10000)
  .refine((rows) => new Set(rows).size === rows.length);
const observed = z
  .strictObject({
    checks: BrokerChecksSchema.optional(),
    checkedAt: z.iso.datetime(),
    source: z.string().min(1).max(300),
    mode: z.enum(['live', 'synthetic']),
    accountIds: accounts,
  })
  .refine(
    (v) =>
      checksMatch(v.checks, v.accountIds.length, v.source, v.mode) &&
      (v.checks === undefined || v.accountIds.length > 0),
  );
export const BrokerReadPolicySchema = z.object({
  id: z.literal('ibkr-read'),
  revision,
  enabled: z.boolean(),
  observation: observed
    .safeExtend({ configurationKey: z.string().regex(/^[a-f0-9]{64}$/) })
    .nullable(),
  updatedAt: z.iso.datetime().optional(),
});
export const BrokerReadAccessSchema = z.strictObject({
  allowedScopes: z.array(z.literal('broker')).max(1),
});
export const BrokerReadChangeSchema = BrokerReadAccessSchema.extend({
  revision,
  humanReviewed: z.literal(true),
});
export const BrokerReadStatusSchema = z
  .strictObject({
    revision,
    enabled: z.boolean(),
    configured: z.boolean(),
    mode: z.enum(['live', 'synthetic']),
    accountIds: accounts,
    status: z.enum(['DISCONNECTED', 'ENABLED', 'UNCONFIGURED']),
    lastCheck: observed.nullable(),
    scope: z.enum(['IBKR_READ_ONLY', 'BROKER_READ_ONLY']),
    executionManagedSeparately: z.literal(true),
    gatewayLoginRevoked: z.literal(false),
  })
  .refine((value) => {
    const check = value.lastCheck;
    if (!check?.checks) return true;
    const allowed = new Set(value.accountIds);
    return (
      value.mode === check.mode &&
      check.accountIds.every((id) => allowed.has(id)) &&
      check.checks.reduce((sum, r) => sum + r.configured, 0) === allowed.size
    );
  });
export type BrokerReadStatus = z.infer<typeof BrokerReadStatusSchema>;
