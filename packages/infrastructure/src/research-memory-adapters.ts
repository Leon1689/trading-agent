import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ResearchMemoryService } from '../../application/src/research-memory.ts';
import {
  ResearchMemoryAccessSchema,
  ResearchMemoryBookSchema,
  ResearchMemorySaveSchema,
  ResearchMemoryRemoveSchema,
} from '../../contracts/src/research-memory.ts';
import type { ResearchMemoryAuthority } from '../../domain/src/research-memory.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
interface MemoryStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(event: object): void;
}
function parse<T>(schema: z.ZodType<T>, value: unknown, stored = false): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TradingError(
      stored ? 'INVALID_MEMORY_RECORD' : 'INVALID_INPUT',
      stored ? '偏好记录无效，请保留原数据。' : '偏好参数无效。',
      stored ? 500 : 400,
    );
  return result.data;
}
export function createResearchMemoryAdapter(
  store: MemoryStore,
  now: () => number,
): Readonly<ResearchMemoryAdapter> {
  const service = new ResearchMemoryService({
    records: {
      get: () => {
        const row = store.get('researchMemory', 'personal');
        return row === null
          ? { id: 'personal', revision: 0, entries: [] }
          : parse(ResearchMemoryBookSchema, row, true);
      },
      save: (entries, revision) =>
        parse(
          ResearchMemoryBookSchema,
          store.put('researchMemory', 'personal', { entries }, revision),
          true,
        ),
    },
    transaction: (work) => store.transaction(work),
    audit: (event) => store.append({ ...event, status: 'OK' }),
    now,
    newId: randomUUID,
  });
  const context = (
    input: { allowedScopes: readonly string[] },
    authority: ResearchMemoryAuthority,
  ): ResearchMemoryAuthority => ({ ...authority, allowedScopes: input.allowedScopes });
  return Object.freeze({
    read: (value: unknown, authority: ResearchMemoryAuthority) => {
      const input = parse(ResearchMemoryAccessSchema, value);
      return service.read(context(input, authority));
    },
    save: (value: unknown, authority: ResearchMemoryAuthority) => {
      const input = parse(ResearchMemorySaveSchema.extend({ id: z.uuid().optional() }), value);
      return service.save(input, context(input, authority));
    },
    remove: (value: unknown, authority: ResearchMemoryAuthority) => {
      const input = parse(ResearchMemoryRemoveSchema.extend({ id: z.uuid() }), value);
      return service.remove(input, context(input, authority));
    },
    forTurn: (revision: unknown) =>
      service.forTurn(parse(z.number().int().nonnegative().safe(), revision)),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface ResearchMemoryAdapter {
  read(
    value: unknown,
    authority: ResearchMemoryAuthority,
  ): ReturnType<ResearchMemoryService['read']>;
  save(
    value: unknown,
    authority: ResearchMemoryAuthority,
  ): ReturnType<ResearchMemoryService['save']>;
  remove(
    value: unknown,
    authority: ResearchMemoryAuthority,
  ): ReturnType<ResearchMemoryService['remove']>;
  forTurn(revision: unknown): ReturnType<ResearchMemoryService['forTurn']>;
}
