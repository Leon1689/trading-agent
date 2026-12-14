import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { LocalPaperService } from '../../application/src/local-paper.ts';
import {
  localReplaceInputSchema,
  localAccountCreateSchema,
  localAccountRecordSchema,
  localConfirmSchema,
  localFillInputSchema,
  localFillRecordSchema,
  localIdSchema,
  localOrderInputSchema,
  localOrderRecordSchema,
  localPaperOrderSchema,
  localPolicySchema,
  localPreviewSchema,
  localRevisionSchema,
} from '../../contracts/src/local-paper.ts';
import type { LocalPaperError, LocalPaperOrderRecord } from '../../domain/src/local-paper.ts';

export interface LocalPaperStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  list(kind: string, page: { limit: number; offset: number }): unknown[];
  paperOrders(query: { accountId?: string; activeOnly?: boolean; limit?: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): unknown;
  transaction<T>(work: () => T): T;
}

/** Validate external/persisted data here; the application only receives typed, named ports. */
export function createLocalPaper(input: {
  store: LocalPaperStore;
  policy: unknown;
  now(): number;
  fail: LocalPaperError;
}): LocalPaperAdapter {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_ORDER'): T => {
    const result = schema.safeParse(value);
    if (result.success) return result.data;
    if (code === 'INVALID_ORDER') {
      const path = result.error.issues[0]?.path ?? [];
      if (path.includes('expiration')) code = 'INVALID_EXPIRATION';
      else if (path.includes('quantity')) code = 'INVALID_QUANTITY';
      else if (path.includes('contract')) code = 'UNVERIFIED_CONTRACT';
      else if (path.includes('symbol')) code = 'INVALID_SYMBOL';
      else if (path.includes('currency')) code = 'UNSUPPORTED_CURRENCY';
      else if (path.includes('eventId')) code = 'EVENT_ID_REQUIRED';
    }
    throw input.fail(code, '本地模拟输入或持久记录结构无效。', 400);
  };
  const account = (value: unknown): ReturnType<typeof localAccountRecordSchema.parse> =>
    parse(localAccountRecordSchema, value, 'ACCOUNT_RECORD_INVALID');
  const record = (value: unknown): LocalPaperOrderRecord => {
    // Historical simulation rows have explicit provenance but predate the nested mode field.
    // Project only on read. Missing preview expiry remains missing and cannot authorize confirmation.
    const legacy = z
      .object({
        synthetic: z.literal(true),
        order: z.object({ mode: z.undefined().optional() }).passthrough(),
      })
      .passthrough()
      .safeParse(value);
    const projected = legacy.success
      ? { ...legacy.data, order: { ...legacy.data.order, mode: 'LOCAL_PAPER' } }
      : value;
    return parse(localOrderRecordSchema, projected, 'ORDER_RECORD_INVALID');
  };
  const orderInput = (value: unknown): ReturnType<typeof localOrderInputSchema.parse> => {
    const normalized = localPaperOrderSchema.safeParse(value);
    if (normalized.success) {
      const { mode: _mode, ...order } = normalized.data;
      return order;
    }
    return parse(localOrderInputSchema, value);
  };
  const service = new LocalPaperService({
    policy: parse(localPolicySchema, input.policy, 'INVALID_EXECUTION_CONFIG'),
    accounts: {
      require: (id) => account(input.store.require('paperAccount', id)),
      list: () => {
        const rows = [];
        for (let offset = 0; ; offset += 1000) {
          const page = input.store.list('paperAccount', { limit: 1000, offset });
          rows.push(...page.map(account));
          if (page.length < 1000) return rows;
        }
      },
      save: (id, value, revision) =>
        account(
          input.store.put(
            'paperAccount',
            id,
            account({ ...value, id, revision: revision + 1 }),
            revision,
          ),
        ),
    },
    orders: {
      require: (id) => record(input.store.require('order', id)),
      list: (query) => input.store.paperOrders(query).map(record),
      save: (id, value, revision) =>
        record(
          input.store.put('order', id, record({ ...value, id, revision: revision + 1 }), revision),
        ),
    },
    fills: {
      get: (id) => {
        const value = input.store.get('paperFill', id);
        return value === null ? null : parse(localFillRecordSchema, value, 'FILL_RECORD_INVALID');
      },
      save: (id, value) => {
        const row = parse(
          localFillRecordSchema,
          { ...value, id, revision: 1 },
          'FILL_RECORD_INVALID',
        );
        return parse(
          localFillRecordSchema,
          input.store.put('paperFill', id, row, 0),
          'FILL_RECORD_INVALID',
        );
      },
    },
    audit: (event) => {
      input.store.append(event);
    },
    transaction: (work) => input.store.transaction(work),
    now: input.now,
    id: randomUUID,
    token: () => randomBytes(24).toString('hex'),
    hash: (value) => createHash('sha256').update(value).digest('hex'),
    fail: input.fail,
  });
  return {
    enabled: () => service.enabled(),
    replaceDraft: (args: unknown) => service.replaceDraft(parse(localReplaceInputSchema, args)),
    createAccount: (args: unknown) => service.createAccount(parse(localAccountCreateSchema, args)),
    account: (id: unknown) => service.account(parse(localIdSchema, id, 'ACCOUNT_REQUIRED')),
    accounts: () => service.accounts(),
    validateOrder: (args: unknown) => service.validateOrder(orderInput(args)),
    preview: (args: unknown) => service.preview(orderInput(args)),
    orders: (id?: unknown) =>
      service.orders(id === undefined ? undefined : parse(localIdSchema, id, 'ACCOUNT_REQUIRED')),
    confirm: (args: unknown) => {
      const preview = localPreviewSchema.safeParse(args);
      const authority = preview.success
        ? { id: preview.data.id, confirmationToken: preview.data.confirmationToken }
        : parse(localConfirmSchema, args, 'CONFIRMATION_REQUIRED');
      return service.confirm(authority);
    },
    cancel: (args: unknown) => service.cancel(parse(localRevisionSchema, args)),
    fill: (args: unknown) => service.fill(parse(localFillInputSchema, args)),
    expireDayOrders: () => service.expireDayOrders(),
  };
}

export type LocalPaperAdapter = {
  enabled(): void;
  replaceDraft(args: unknown): ReturnType<LocalPaperService['replaceDraft']>;
  createAccount(args: unknown): ReturnType<LocalPaperService['createAccount']>;
  account(id: unknown): ReturnType<LocalPaperService['account']>;
  accounts(): ReturnType<LocalPaperService['accounts']>;
  validateOrder(args: unknown): ReturnType<LocalPaperService['validateOrder']>;
  preview(args: unknown): ReturnType<LocalPaperService['preview']>;
  orders(id?: unknown): ReturnType<LocalPaperService['orders']>;
  confirm(args: unknown): ReturnType<LocalPaperService['confirm']>;
  cancel(args: unknown): ReturnType<LocalPaperService['cancel']>;
  fill(args: unknown): ReturnType<LocalPaperService['fill']>;
  expireDayOrders(): ReturnType<LocalPaperService['expireDayOrders']>;
};
