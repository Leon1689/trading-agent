import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';
import type { OrderDependencies } from '../../domain/src/order-state.ts';

const identity = z.strictObject({ id: z.string().min(1).max(160) });
const policy = z.strictObject({
  revision: z.number().int().positive(),
  enabled: z.union([z.literal(1), z.literal(0)]),
});
/** Local reads only. Check the independent broker-read gate again inside the submit transaction. */
export function createCollateralSource(input: {
  database: DatabaseSync;
  read: (id: string) => unknown;
  allowed: () => readonly string[];
  fixture: boolean;
  required: boolean;
}): NonNullable<OrderDependencies['collateralSource']> {
  return (accountId) => {
    const db = input.database;
    const latest = db
      .prepare(
        `SELECT id FROM records WHERE kind='snapshot'
     AND (json_extract(body,'$.accountId')=? OR json_extract(body,'$.data.accountId')=?)
     ORDER BY rowid DESC LIMIT 1`,
      )
      .get(accountId, accountId);
    if (!latest && !input.required) return null;
    const gate = db
      .prepare(
        `SELECT revision,json_extract(body,'$.enabled') AS enabled FROM records
      WHERE kind='brokerReadConnection' AND id='ibkr-read'`,
      )
      .get();
    const access = gate === undefined ? { revision: 0, enabled: 1 } : policy.safeParse(gate).data;
    if (access?.enabled !== 1 || !input.allowed().includes(accountId))
      return { issue: 'PERMISSION' };
    if (!latest) return { issue: 'MISSING' };
    const key = identity.safeParse(latest);
    if (!key.success) return { issue: 'INCOMPLETE' };
    return {
      value: input.read(key.data.id),
      fixture: input.fixture,
      policyRevision: access.revision,
    };
  };
}
