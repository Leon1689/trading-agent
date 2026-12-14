import { z } from 'zod';
const count = z.number().int().nonnegative().max(10000);
export const BrokerChecksSchema = z
  .array(
    z
      .strictObject({
        broker: z.enum(['ibkr', 'moomoo', 'webull', 'rockflow']),
        configured: count.min(1),
        matched: count.max(1000),
        outcome: z.enum(['ALL_LISTED', 'SOME_LISTED', 'NONE_LISTED', 'UNAVAILABLE']),
        reason: z.enum(['AUTHORIZATION', 'IDENTITY', 'RESPONSE', 'READ_FAILED']).nullable(),
      })
      .refine(({ configured, matched, outcome, reason }) => {
        if (matched > configured) return false;
        if (outcome === 'UNAVAILABLE') return matched === 0 && reason !== null;
        return (
          reason === null &&
          outcome ===
            (matched === 0 ? 'NONE_LISTED' : matched === configured ? 'ALL_LISTED' : 'SOME_LISTED')
        );
      }),
  )
  .min(1)
  .max(4)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.broker)).size === rows.length &&
      rows.reduce((n, r) => n + r.matched, 0) <= 1000,
  );
export type BrokerChecks = z.infer<typeof BrokerChecksSchema>;
export function checksMatch(
  checks: BrokerChecks | undefined,
  total: number,
  source?: string,
  mode?: string,
): boolean {
  if (checks === undefined) return true;
  if (mode === 'synthetic' || (mode !== undefined && mode !== 'live')) return false;
  if (
    source !== undefined &&
    source !== (checks.length === 1 ? checks[0]!.broker : 'configured_brokers')
  )
    return false;
  return checks.reduce((n, r) => n + r.matched, 0) === total;
}
