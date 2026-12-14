import { z } from 'zod';
import { BrokerReadPolicySchema } from '../../contracts/src/broker-read-connection.ts';
import { PaperConversions } from '../../application/src/paper-conversion.ts';
import { ConversionEntrySchema } from '../../contracts/src/paper-conversion.ts';
import type { ConversionEntry } from '../../contracts/src/paper-conversion.ts';
import { ConversionLimitsSchema } from '../../contracts/src/conversion-policy.ts';
import type { ConversionLimit } from '../../contracts/src/conversion-policy.ts';
import {
  requireConversion as check,
  pendingConversion,
} from '../../domain/src/paper-conversion.ts';
import type { OrderDependencies } from '../../domain/src/order-state.ts';
import type { DatabaseSync } from 'node:sqlite';
interface CreateOrdersInput {
  store: {
    db: DatabaseSync;
    require(kind: string, id: string): unknown;
    put(kind: string, id: string, body: object, revision: number): unknown;
    append(value: object): unknown;
  };
  readAccounts?: () => readonly string[];
  guardBrokerRead?: <T>(
    signal: AbortSignal,
    work: (active: AbortSignal) => Promise<T>,
  ) => Promise<T>;
  config: {
    providers?: {
      mode: string;
      ibkr?: { baseUrl?: string; accountIds?: readonly string[] } | null;
    };
    execution: {
      mode: string;
      ibkr?: {
        environment?: string;
        baseUrl?: string;
        accountIds?: readonly string[];
        conversionLimits?: readonly ConversionLimit[];
      } | null;
    };
  };
  gateway: { conversion?: PaperConversionGateway };
}
import type { PaperConversionGateway } from './ibkr-conversion.ts';
const stamp = z.iso.datetime();
const saved = z.strictObject({
  id: z.string(),
  revision: z.literal(1),
  updatedAt: stamp,
  accountId: z.string(),
  entry: ConversionEntrySchema,
});
const marker = z.strictObject({
  id: z.string(),
  revision: z.number().int().positive().safe(),
  updatedAt: stamp,
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  stage: z.string().min(1),
});
const ref = (id: string, n: number): string => id + ':' + String(n).padStart(16, '0');
const journal = 'paperConversionEvent';
const head = 'paperConversionHead';

export function createConversions(
  input: CreateOrdersInput,
  d: OrderDependencies,
): PaperConversions {
  const { store, config } = input;
  const gate =
    input.guardBrokerRead ??
    (async <T>(s: AbortSignal, work: (signal: AbortSignal) => Promise<T>): Promise<T> => work(s));
  function readRevision(): number {
    const exists = store.db
      .prepare("SELECT id FROM records WHERE kind='brokerReadConnection' AND id='ibkr-read'")
      .get();
    if (!exists) return 0;
    const current = BrokerReadPolicySchema.safeParse(
      store.require('brokerReadConnection', 'ibkr-read'),
    );
    check(current.success, 'BROKER_CONNECTION_INVALID');
    return current.data.enabled ? current.data.revision : -1;
  }
  function policy(id: string): ConversionLimit | null {
    const { execution: e, providers: r } = config;
    if (
      e.mode !== 'IBKR_PAPER' ||
      e.ibkr?.environment !== 'PAPER' ||
      !e.ibkr.baseUrl ||
      !e.ibkr.accountIds?.includes(id) ||
      r?.mode !== 'live' ||
      r.ibkr?.baseUrl !== e.ibkr.baseUrl ||
      !r.ibkr.accountIds?.includes(id) ||
      !input.readAccounts?.().includes(id) ||
      !input.gateway.conversion ||
      readRevision() < 0
    )
      return null;
    const valid = ConversionLimitsSchema.safeParse(e.ibkr.conversionLimits);
    return valid.data?.find((x) => x.accountId === id) ?? null;
  }
  function gateway(id: string): PaperConversionGateway {
    check(policy(id) && input.gateway.conversion, 'CONVERSION_DISABLED', 403);
    return input.gateway.conversion;
  }
  function history(id: string): ConversionEntry[] {
    const pointer = store.db.prepare('SELECT id FROM records WHERE kind=? AND id=?').get(head, id);
    const rows = store.db
      .prepare(
        "SELECT id FROM records WHERE kind=? AND (id LIKE ? OR json_extract(body,'$.accountId')=?) ORDER BY id LIMIT 20001",
      )
      .all(journal, id + ':%', id);
    const error = 'CONVERSION_RECORD';
    if (!pointer) {
      check(rows.length === 0, error);
      return [];
    }
    const top = marker.safeParse(store.require(head, id));
    check(
      top.success &&
        top.data.id === id &&
        top.data.revision === rows.length &&
        rows.length <= 20000,
      error,
    );
    let prior: ConversionEntry | null = null;
    const result: ConversionEntry[] = [];
    for (const row of rows) {
      const revision = result.length + 1;
      const expected = ref(id, revision);
      check(row.id === expected, error);
      const parsed = saved.safeParse(store.require(journal, expected));
      check(parsed.success && parsed.data.accountId === id && parsed.data.id === expected, error);
      const e = parsed.data.entry;
      const { hash, ...body } = e;
      check(
        e.revision === revision &&
          e.accountId === id &&
          d.hash(body) === hash &&
          e.previousHash === (prior?.hash ?? null),
        error,
      );
      if (prior) {
        const a = prior.record;
        const b = e.record;
        check(Date.parse(b.updatedAt) >= Date.parse(a.updatedAt), error);
        if (pendingConversion(a.stage)) {
          check(
            a.conversionId === b.conversionId &&
              a.clientOrderId === b.clientOrderId &&
              a.startedAt === b.startedAt &&
              prior.gatewayKey === e.gatewayKey &&
              (!a.orderId || a.orderId === b.orderId) &&
              d.hash(a.basis.estimate.instrument) === d.hash(b.basis.estimate.instrument),
            error,
          );
        } else
          check(
            a.conversionId !== b.conversionId && b.action === 'CONVERT' && b.stage === 'SUBMITTING',
            error,
          );
      } else check(e.record.stage === 'SUBMITTING' && e.record.action === 'CONVERT', error);
      result.push(e);
      prior = e;
    }
    check(prior?.hash === top.data.hash && prior.record.stage === top.data.stage, error);
    return result;
  }
  return new PaperConversions({
    d,
    policy,
    readRevision,
    history,
    key: () =>
      d.hash([
        config.execution.mode,
        config.execution.ibkr?.baseUrl,
        config.providers?.ibkr?.baseUrl,
        config.execution.ibkr?.environment,
      ]),
    allocated(id) {
      return !!store.db
        .prepare(
          "SELECT id FROM records WHERE (kind IN ('executionBudget','executionProtection','fundingTracking') AND id=?) OR (kind='strategyAllocation' AND json_extract(body,'$.accountId')=?) LIMIT 1",
        )
        .get(id, id);
    },
    save(entry) {
      const { record: r, accountId: id, revision } = entry;
      check(
        revision <= 20000 &&
          (revision <= 19500 || r.action !== 'CONVERT' || r.stage !== 'SUBMITTING'),
        'CONVERSION_RECORD',
      );
      store.put(journal, ref(id, revision), { accountId: id, entry }, 0);
      store.put(head, id, { hash: entry.hash, stage: r.stage }, revision - 1);
      store.append({
        actor: 'human',
        operation: 'paper.conversion.' + r.stage,
        environment: 'PAPER',
        accountId: id,
        sequence: revision,
        conversionId: r.conversionId,
        action: r.action,
      });
    },
    estimate: (t, id, s, frozen) =>
      gate(s, (active) => gateway(t.accountId).estimate(t, id, active, frozen)),
    session: (t, s) => gate(s, (active) => gateway(t.accountId).session(t, active)),
    inspect: (t, c, id, s) => gate(s, (active) => gateway(t.accountId).inspect(t, c, id, active)),
    submit: (t, c, s, g) => gateway(t.accountId).submit(t, c, s, g),
    reply: (t, id, a, s, g) => gateway(t.accountId).reply(t, id, a, s, g),
    cancel: (t, id, s, g) => gateway(t.accountId).cancel(t, id, s, g),
  });
}
