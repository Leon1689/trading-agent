import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ConditionalPaperService } from '../../application/src/conditional-paper.ts';
import {
  conditionalCreateSchema,
  conditionalEvaluateSchema,
  conditionalEvaluationRecordSchema,
  conditionalIdSchema,
  conditionalPageSchema,
  conditionalRecordSchema,
  conditionalResultSchema,
  conditionalRevisionSchema,
} from '../../contracts/src/conditional-paper.ts';
import {
  localOrderRecordSchema,
  localPaperOrderSchema,
  localPreviewSchema,
} from '../../contracts/src/local-paper.ts';
import type {
  ConditionalPorts,
  ConditionalRecord,
  ConditionalResult,
} from '../../domain/src/conditional-paper.ts';
import type {
  LocalPaperOrder,
  LocalPaperOrderInput,
  LocalPaperOrderRecord,
} from '../../domain/src/local-paper.ts';

export interface ConditionalStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  list(kind: string, page: { limit: number; offset: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): unknown;
  transaction<T>(work: () => T): T;
}
export function createConditionalPaper(input: {
  store: ConditionalStore;
  now(): number;
  fail: ConditionalPorts['fail'];
  validateOrder(input: LocalPaperOrderInput): unknown;
  previewOrder(input: LocalPaperOrder): unknown;
}): Readonly<ConditionalPaperAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_CONDITION'): T => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const path = result.error.issues[0]?.path ?? [];
      if (code === 'INVALID_CONDITION') {
        if (path.includes('quantity')) code = 'INVALID_QUANTITY';
        else if (path.includes('multiplier')) code = 'UNVERIFIED_CONTRACT';
        else if (path.includes('source') || path.includes('synthetic')) code = 'SOURCE_REQUIRED';
        else if (path.includes('priceUnit') || path.includes('currency'))
          code = 'UNKNOWN_PRICE_BASIS';
        else if (path.includes('eventId')) code = 'EVENT_ID_REQUIRED';
      }
      throw input.fail(code, '本地条件输入或持久记录结构无效。');
    }
    return result.data;
  };
  const condition = (value: unknown): ConditionalRecord =>
    parse(conditionalRecordSchema, value, 'CONDITION_RECORD_INVALID');
  const order = (value: unknown): LocalPaperOrderRecord =>
    parse(localOrderRecordSchema, value, 'ORDER_RECORD_INVALID');
  const service = new ConditionalPaperService({
    conditions: {
      require: (id) => condition(input.store.require('conditionOrder', id)),
      list: (page) => input.store.list('conditionOrder', page).map(condition),
      save: (id, value, revision) =>
        condition(input.store.put('conditionOrder', id, value, revision)),
    },
    evaluations: {
      get: (id) => {
        const row = input.store.get('conditionEvaluation', id);
        return row === null
          ? null
          : parse(conditionalEvaluationRecordSchema, row, 'CONDITION_RECORD_INVALID');
      },
      create: (id, value) => {
        input.store.put(
          'conditionEvaluation',
          id,
          {
            ...value,
            result: parse(conditionalResultSchema, value.result, 'CONDITION_RESULT_INVALID'),
          },
          0,
        );
      },
    },
    accounts: {
      require: (id) => {
        parse(
          z.object({ id: z.string(), currency: z.literal('USD'), mode: z.literal('LOCAL_PAPER') }),
          input.store.require('paperAccount', id),
          'ACCOUNT_RECORD_INVALID',
        );
      },
    },
    drafts: {
      validate: (args) =>
        parse(localPaperOrderSchema, input.validateOrder(args), 'ORDER_RECORD_INVALID'),
      preview: (args) =>
        parse(localPreviewSchema, input.previewOrder(args), 'ORDER_RECORD_INVALID'),
      require: (id) => order(input.store.require('order', id)),
      supersede: (record, nextId) => {
        input.store.put(
          'order',
          record.id,
          { ...record, status: 'CANCELLED', supersededBy: nextId },
          record.revision,
        );
      },
    },
    audit: {
      evaluated: (value) => {
        input.store.append({ operation: 'condition.evaluate', ...value, orderSubmitted: false });
      },
    },
    now: input.now,
    newId: randomUUID,
    digest: (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    transaction: (work) => input.store.transaction(work),
    fail: input.fail,
  });
  return Object.freeze({
    create: (args: unknown) => service.create(parse(conditionalCreateSchema, args)),
    list: (args: unknown = {}) => service.list(parse(conditionalPageSchema, args)),
    get: (id: unknown) => service.get(parse(conditionalIdSchema, id)),
    cancel: (args: unknown, validate?: (record: ConditionalRecord) => void) =>
      service.cancel(parse(conditionalRevisionSchema, args), validate),
    evaluate: (args: unknown, validate?: (result: ConditionalResult) => void) =>
      service.evaluate(parse(conditionalEvaluateSchema, args), validate),
    previewTriggered: (args: unknown) =>
      service.previewTriggered(parse(conditionalRevisionSchema, args)),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface ConditionalPaperAdapter {
  create(args: unknown): ReturnType<ConditionalPaperService['create']>;
  list(args?: unknown): ReturnType<ConditionalPaperService['list']>;
  get(id: unknown): ReturnType<ConditionalPaperService['get']>;
  cancel(
    args: unknown,
    validate?: (record: ConditionalRecord) => void,
  ): ReturnType<ConditionalPaperService['cancel']>;
  evaluate(
    args: unknown,
    validate?: (result: ConditionalResult) => void,
  ): ReturnType<ConditionalPaperService['evaluate']>;
  previewTriggered(args: unknown): ReturnType<ConditionalPaperService['previewTriggered']>;
}
