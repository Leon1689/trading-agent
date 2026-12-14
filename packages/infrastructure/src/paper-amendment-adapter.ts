import { z } from 'zod';
import { PaperAmendments } from '../../application/src/paper-amendment.ts';
import { checkAmendment as check } from '../../domain/src/paper-amendment.ts';
import type { OrderRecord, OrderDependencies } from '../../domain/src/order-state.ts';
import { AmendmentJournalSchema } from '../../contracts/src/paper-amendment.ts';
import type { AmendmentJournal } from '../../contracts/src/paper-amendment.ts';
import type { DatabaseSync } from 'node:sqlite';
interface CreateOrdersInput {
  store: {
    db: DatabaseSync;
    require(kind: string, id: string): unknown;
    put(kind: string, id: string, body: object, revision: number): unknown;
    append(value: object): unknown;
  };
  gateway: {
    session?: unknown;
    reply?: unknown;
    inspectAmendment?(terms: unknown, signal?: AbortSignal): Promise<unknown>;
    estimateAmendment?(terms: unknown, previewId: string, signal?: AbortSignal): Promise<unknown>;
    modifyPrice?(terms: unknown, signal?: AbortSignal, guard?: () => void): Promise<unknown>;
  };
  config: {
    execution: {
      mode: string;
      ibkr?: {
        baseUrl?: string;
        environment?: string;
        accountIds?: readonly string[];
        amendmentAccountIds?: readonly string[];
      } | null;
    };
  };
}

const saved = z.strictObject({
  id: z.string(),
  revision: z.literal(1),
  updatedAt: z.iso.datetime(),
  orderId: z.string(),
  journal: AmendmentJournalSchema,
});
const recordId = (id: string, revision: number): string =>
  id + ':' + String(revision).padStart(16, '0');
export function createAmendments(
  input: Pick<CreateOrdersInput, 'store' | 'gateway' | 'config'>,
  orders: OrderDependencies,
): PaperAmendments {
  const { store, gateway } = input;
  const key = (): string =>
    orders.hash([
      input.config.execution.mode,
      input.config.execution.ibkr?.baseUrl ?? null,
      input.config.execution.ibkr?.environment ?? null,
    ]);
  const enabled = (id: string): boolean => {
    const exec = input.config.execution;
    return (
      exec.mode === 'IBKR_PAPER' &&
      exec.ibkr?.environment === 'PAPER' &&
      !!exec.ibkr.baseUrl &&
      exec.ibkr.accountIds?.includes(id) === true &&
      exec.ibkr.amendmentAccountIds?.includes(id) === true &&
      !!gateway.inspectAmendment &&
      !!gateway.estimateAmendment &&
      !!gateway.modifyPrice &&
      !!gateway.session &&
      !!gateway.reply
    );
  };
  function latest(row: OrderRecord): AmendmentJournal | null {
    const stored = store.db
      .prepare(
        "SELECT id FROM records WHERE kind='orderAmendment' AND json_extract(body,'$.orderId')=? ORDER BY id DESC LIMIT 1",
      )
      .get(row.id);
    if (!row.amendment) {
      check(!stored, 'AMENDMENT_RECORD');
      return null;
    }
    const id = recordId(row.id, row.amendment.revision);
    check(stored && stored.id === id, 'AMENDMENT_RECORD');
    const parsed = saved.safeParse(store.require('orderAmendment', id));
    check(
      parsed.success && parsed.data.id === id && parsed.data.orderId === row.id,
      'AMENDMENT_RECORD',
    );
    const journal = parsed.data.journal;
    const { hash, ...body } = journal;
    const t = journal.basis.terms;
    check(
      hash === orders.hash(body) &&
        journal.orderRevision <= row.revision &&
        journal.orderId === row.id &&
        journal.accountId === row.fields.accountId &&
        t.brokerOrderId === row.brokerOrderId &&
        t.clientOrderId === row.clientOrderId &&
        orders.hash(journal.amendment) === orders.hash(row.amendment) &&
        Object.keys(t.fields).every(
          (k) =>
            Reflect.get(row.fields, k) ===
            (k === 'limitPrice' && journal.amendment.stage === 'OBSERVED'
              ? t.targetLimit
              : Reflect.get(t.fields, k)),
        ),
      'AMENDMENT_RECORD',
    );
    return journal;
  }
  return new PaperAmendments({
    orders,
    key,
    enabled,
    latest,
    linked(id) {
      return !!store.db
        .prepare(
          "SELECT id FROM records WHERE (kind='strategyAllocationOrigin' AND id=?) OR (kind='strategyAllocationDraft' AND json_extract(body,'$.draftId')=?) LIMIT 1",
        )
        .get(id, id);
    },
    inspect(terms, signal) {
      check(enabled(terms.fields.accountId) && gateway.inspectAmendment, 'AMENDMENT_DISABLED', 403);
      return gateway.inspectAmendment(terms, signal);
    },
    estimate(terms, id, signal) {
      check(
        enabled(terms.fields.accountId) && gateway.estimateAmendment,
        'AMENDMENT_DISABLED',
        403,
      );
      return gateway.estimateAmendment(terms, id, signal);
    },
    modify(terms, signal, guard) {
      check(enabled(terms.fields.accountId) && gateway.modifyPrice, 'AMENDMENT_DISABLED', 403);
      return gateway.modifyPrice(terms, signal, guard);
    },
    save(record) {
      const { orderId, amendment } = record;
      store.put(
        'orderAmendment',
        recordId(orderId, amendment.revision),
        { orderId, journal: record },
        0,
      );
      store.append({
        operation: 'order.amendment.' + amendment.stage,
        actor: 'human',
        orderId,
        orderRevision: record.orderRevision,
        accountId: record.accountId,
        action: amendment.action,
        environment: 'PAPER',
        amendmentId: amendment.id,
        sequence: amendment.revision,
      });
    },
  });
}
