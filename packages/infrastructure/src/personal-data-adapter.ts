import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PersonalDataService } from '../../application/src/personal-data.ts';
import { personalDataDefaults } from '../../domain/src/personal-data.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import {
  PersonalDataPreviewSchema,
  PersonalDataExportSchema,
  PersonalDataClearSchema,
} from '../../contracts/src/personal-data.ts';
import type { PersonalDataCategory } from '../../contracts/src/personal-data.ts';
import { ResearchMemoryBookSchema } from '../../contracts/src/research-memory.ts';
import type {
  PersonalDataContext,
  PersonalDataRecord,
} from '../../application/src/personal-data.ts';
interface Store {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(value: object): void;
}
const meta = {
  id: z.string(),
  revision: z.number().int().nonnegative().safe(),
  updatedAt: z.iso.datetime().optional(),
};
const profile = z.object({
  ...meta,
  displayName: z.string().max(80),
  bio: z.string().max(500),
  mode: z.literal('LOCAL_SINGLE_USER'),
});
const display = z.object({
  ...meta,
  language: z.enum(['zh', 'zh-TW', 'en']),
  timezone: z.string().min(1).max(100),
});
const rawSchema = z.record(z.string(), z.unknown());
const previewRecord = z.object({ ...meta, preview: PersonalDataPreviewSchema, used: z.boolean() });
const locations: Record<PersonalDataCategory, [string, string]> = {
  PROFILE: ['profile', 'local'],
  DISPLAY: ['settings', 'display'],
  RESEARCH_MEMORY: ['researchMemory', 'personal'],
};
const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
function valid<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TradingError('PERSONAL_DATA_INVALID', '个人数据记录无效，请保留原数据并核对。', 409);
  return result.data;
}
export interface PersonalDataAdapter {
  prepare(
    input: Parameters<PersonalDataService['prepare']>[0],
    context: PersonalDataContext,
  ): z.infer<typeof PersonalDataPreviewSchema>;
  export(
    input: Parameters<PersonalDataService['export']>[0],
    context: PersonalDataContext,
  ): z.infer<typeof PersonalDataExportSchema>;
  clear(
    input: Parameters<PersonalDataService['clear']>[0],
    context: PersonalDataContext,
  ): z.infer<typeof PersonalDataClearSchema>;
}
export function createPersonalDataAdapter(store: Store, now: () => number): PersonalDataAdapter {
  const read = (category: PersonalDataCategory): PersonalDataRecord => {
    const [kind, id] = locations[category];
    const raw = store.get(kind, id);
    const fallback = {
      id,
      revision: 0,
      ...personalDataDefaults[category],
      ...(category === 'PROFILE' ? { mode: 'LOCAL_SINGLE_USER' } : {}),
    };
    const value = raw ?? fallback;
    let revision: number;
    let data: Record<string, unknown>;
    let count: number;
    if (category === 'PROFILE') {
      const p = valid(profile, value);
      revision = p.revision;
      data = { displayName: p.displayName, bio: p.bio };
      count = raw === null ? 0 : 1;
    } else if (category === 'DISPLAY') {
      const p = valid(display, value);
      revision = p.revision;
      data = { language: p.language, timezone: p.timezone };
      count = raw === null ? 0 : 1;
    } else {
      const p = valid(ResearchMemoryBookSchema, value);
      revision = p.revision;
      data = { entries: p.entries };
      count = p.entries.length;
    }
    return { revision, data, count, fingerprint: hash(JSON.stringify(value)) };
  };
  const service = new PersonalDataService(
    {
      read,
      clear(category, revision) {
        const [kind, id] = locations[category];
        const raw = store.get(kind, id);
        // Advance the revision even for empty/default records to invalidate old clients.
        const original = raw === null ? {} : valid(rawSchema, raw);
        store.put(
          kind,
          id,
          {
            ...original,
            ...personalDataDefaults[category],
            ...(category === 'PROFILE' ? { mode: 'LOCAL_SINGLE_USER' } : {}),
          },
          revision,
        );
      },
      savePreview: (preview) => {
        store.put('personalDataPreview', preview.id, { preview, used: false }, 0);
      },
      readPreview: (id) => valid(previewRecord, store.get('personalDataPreview', id)),
      consumePreview(id) {
        const row = valid(previewRecord, store.get('personalDataPreview', id));
        if (row.used) throw new TradingError('PERSONAL_DATA_PREVIEW_STALE', '预览已使用。', 409);
        store.put('personalDataPreview', id, { preview: row.preview, used: true }, row.revision);
      },
      transaction: (work) => store.transaction(work),
      audit: (value) => store.append(value),
    },
    now,
    randomUUID,
    hash,
  );
  return {
    prepare: (input: Parameters<PersonalDataService['prepare']>[0], context: PersonalDataContext) =>
      PersonalDataPreviewSchema.parse(service.prepare(input, context)),
    export: (input: Parameters<PersonalDataService['export']>[0], context: PersonalDataContext) =>
      PersonalDataExportSchema.parse(service.export(input, context)),
    clear: (input: Parameters<PersonalDataService['clear']>[0], context: PersonalDataContext) =>
      PersonalDataClearSchema.parse(service.clear(input, context)),
  };
}
