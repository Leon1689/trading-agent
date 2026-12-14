import { z } from 'zod';
import { createHash } from 'node:crypto';
import {
  ExecutionResolutionRecordSchema,
  ExecutionResolutionPreviewSchema,
} from '../../contracts/src/execution-resolutions.ts';
import type { ExecutionResolutionRepository } from '../../application/src/execution-resolutions.ts';
interface ExecutionResolutionStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
}
import type { ReconciliationErrorFactory } from '../../domain/src/reconciliation.ts';

export function createExecutionResolutionRepository(
  store: ExecutionResolutionStore,
  fail: ReconciliationErrorFactory,
): ExecutionResolutionRepository {
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw fail('EXECUTION_RESOLUTION_CORRUPT', '裁决记录结构无效，请保留原始证据并核对。', 409);
    return result.data;
  };
  const headSchema = z.object({
    id: z.string(),
    revision: z.number().int().positive(),
    record: ExecutionResolutionRecordSchema,
  });
  const previewSchema = z.object({
    id: z.string(),
    revision: z.number().int().positive(),
    preview: ExecutionResolutionPreviewSchema,
    owner: z.string().min(1),
    used: z.boolean(),
  });
  return {
    current: (key) => {
      const raw = store.get('executionResolution', key);
      if (!raw) return null;
      const head = parse(headSchema, raw);
      const event = parse(
        z.object({ id: z.string(), record: ExecutionResolutionRecordSchema }),
        store.require('executionResolutionEvent', head.record.eventId),
      );
      if (
        head.id !== key ||
        head.record.key !== key ||
        head.revision !== head.record.revision ||
        event.id !== head.record.eventId ||
        JSON.stringify(event.record) !== JSON.stringify(head.record)
      )
        throw fail('EXECUTION_RESOLUTION_CORRUPT', '裁决头记录与不可变事件不一致。', 409);
      return head.record;
    },
    save: (value, revision, context) => {
      const record = parse(ExecutionResolutionRecordSchema, value);
      if (record.revision !== revision + 1)
        throw fail('EXECUTION_RESOLUTION_CORRUPT', '裁决版本不连续。', 409);
      store.put(
        'executionResolutionEvent',
        record.eventId,
        {
          record,
          authority: 'HUMAN_UI',
          sessionHash: createHash('sha256').update(context.humanSessionId).digest('hex'),
          traceId: context.traceId,
        },
        0,
      );
      store.put('executionResolution', record.key, { record }, revision);
    },
    savePreview: (preview, owner) => {
      store.put(
        'executionResolutionPreview',
        preview.id,
        { preview: parse(ExecutionResolutionPreviewSchema, preview), owner, used: false },
        0,
      );
    },
    readPreview: (id) => {
      const row = parse(previewSchema, store.require('executionResolutionPreview', id));
      if (row.id !== id || row.preview.id !== id)
        throw fail('EXECUTION_RESOLUTION_CORRUPT', '裁决预览身份不一致。', 409);
      return row;
    },
    consumePreview: (id, revision) => {
      const row = parse(previewSchema, store.require('executionResolutionPreview', id));
      if (row.used || row.revision !== revision)
        throw fail('EXECUTION_RESOLUTION_STALE', '裁决预览已使用。', 409);
      store.put(
        'executionResolutionPreview',
        id,
        { preview: row.preview, owner: row.owner, used: true },
        revision,
      );
    },
    transaction: (work) => store.transaction(work),
  };
}
