import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createResearchFollow } from '../../application/src/research-follow.ts';
import type { ResearchFollowPorts } from '../../application/src/research-follow.ts';
import { ResearchFollowReportSchema } from '../../contracts/src/research-follow.ts';
interface Store {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(value: object): void;
}
export function createResearchFollowAdapter(
  input: Omit<ResearchFollowPorts, 'repository' | 'hash'> & { store: Store },
): ReturnType<typeof createResearchFollow> {
  const store = input.store;
  return createResearchFollow({
    ...input,
    hash: (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    repository: {
      transaction: (work) => store.transaction(work),
      get: (id) => {
        const raw = store.get('researchFollowReport', id);
        if (!raw) return null;
        const row = z.record(z.string(), z.unknown()).parse(raw);
        const { updatedAt: _time, ...body } = row;
        return ResearchFollowReportSchema.parse(body);
      },
      save: (report) => {
        store.put('researchFollowReport', report.id, report, 0);
      },
      draft: (key) => {
        const value = store.get('researchFollowDraft', key);
        return value ? z.object({ draftId: z.string() }).parse(value).draftId : null;
      },
      saveDraft: (key, draftId) => {
        store.put('researchFollowDraft', key, { draftId }, 0);
      },
      audit: (operation, id) => store.append({ operation, id }),
    },
  });
}
