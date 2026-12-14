import { TradingError } from '../../domain/src/trading-error.ts';
import { personalDataFields, retainedPersonalData } from '../../domain/src/personal-data.ts';
import type {
  PersonalDataCategory,
  PersonalDataPreview,
} from '../../contracts/src/personal-data.ts';
export interface PersonalDataRecord {
  revision: number;
  count: number;
  fingerprint: string;
  data: Record<string, unknown>;
}
export interface PersonalDataContext {
  authority: 'HUMAN_UI';
  humanSessionId?: string;
  allowedScopes: readonly string[];
  signal?: AbortSignal;
}
export interface PersonalDataRepository {
  read(category: PersonalDataCategory): PersonalDataRecord;
  clear(category: PersonalDataCategory, revision: number): void;
  savePreview(preview: PersonalDataPreview): void;
  readPreview(id: string): { preview: PersonalDataPreview; used: boolean };
  consumePreview(id: string): void;
  transaction<T>(work: () => T): T;
  audit(event: object): void;
}
export class PersonalDataService {
  private readonly records: PersonalDataRepository;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly hash: (value: string) => string;
  constructor(
    records: PersonalDataRepository,
    now: () => number,
    newId: () => string,
    hash: (value: string) => string,
  ) {
    this.records = records;
    this.now = now;
    this.newId = newId;
    this.hash = hash;
  }
  private guard(categories: readonly PersonalDataCategory[], context: PersonalDataContext): void {
    context.signal?.throwIfAborted();
    if (context.authority !== 'HUMAN_UI')
      throw new TradingError('HUMAN_REQUIRED', '请从已登录界面管理个人数据。', 403);
    if (categories.includes('RESEARCH_MEMORY') && !context.allowedScopes.includes('portfolio'))
      throw new TradingError('MEMORY_SCOPE_REQUIRED', '请单独允许读取私人研究偏好。', 403);
  }
  private digestOf(
    value: Omit<PersonalDataPreview, 'digest'>,
    context: PersonalDataContext,
  ): string {
    const { id, action, createdAt, expiresAt, items, retained } = value;
    return this.hash(
      JSON.stringify([
        'personal-fields-v2',
        context.humanSessionId ?? null,
        id,
        action,
        createdAt,
        expiresAt,
        items.map(({ category, revision, count, fingerprint, fields }) => [
          category,
          revision,
          count,
          fingerprint,
          fields,
        ]),
        retained,
      ]),
    );
  }
  prepare(
    input: { categories: PersonalDataCategory[]; action: 'EXPORT' | 'CLEAR' },
    context: PersonalDataContext,
  ): PersonalDataPreview {
    this.guard(input.categories, context);
    return this.records.transaction(() => {
      const at = this.now();
      const value = {
        id: this.newId(),
        action: input.action,
        createdAt: new Date(at).toISOString(),
        expiresAt: new Date(at + 300000).toISOString(),
        items: [...input.categories].sort().map((category) => {
          const row = this.records.read(category);
          return {
            category,
            revision: row.revision,
            count: row.count,
            fingerprint: row.fingerprint,
            fields: [...personalDataFields[category]],
          };
        }),
        retained: [...retainedPersonalData],
      };
      const preview = {
        ...value,
        digest: this.digestOf(value, context),
      };
      this.records.savePreview(preview);
      return preview;
    });
  }
  private current(
    input: { id: string; digest: string; humanReviewed: true },
    action: 'EXPORT' | 'CLEAR',
    context: PersonalDataContext,
  ): PersonalDataPreview {
    if (input.humanReviewed !== true)
      throw new TradingError('CONFIRMATION_REQUIRED', '请先核对本次个人字段操作。', 400);
    const saved = this.records.readPreview(input.id);
    const preview = saved.preview;
    this.guard(
      preview.items.map((row) => row.category),
      context,
    );
    if (
      saved.used ||
      preview.id !== input.id ||
      preview.digest !== this.digestOf(preview, context) ||
      preview.action !== action ||
      preview.digest !== input.digest ||
      this.now() < Date.parse(preview.createdAt) ||
      this.now() >= Date.parse(preview.expiresAt)
    )
      throw new TradingError(
        'PERSONAL_DATA_PREVIEW_STALE',
        '预览已使用、过期或不匹配，请重新预览。',
        409,
      );
    for (const item of preview.items) {
      const current = this.records.read(item.category);
      if (item.revision !== current.revision || item.fingerprint !== current.fingerprint)
        throw new TradingError('PERSONAL_DATA_PREVIEW_STALE', '个人数据已改变，请重新预览。', 409);
    }
    return preview;
  }
  export(
    input: { id: string; digest: string; humanReviewed: true },
    context: PersonalDataContext,
  ): object {
    return this.records.transaction(() => {
      const preview = this.current(input, 'EXPORT', context);
      const records = preview.items.map(({ category }) => {
        const row = this.records.read(category);
        return { category, revision: row.revision, data: row.data };
      });
      context.signal?.throwIfAborted();
      this.records.consumePreview(preview.id);
      this.records.audit({
        operation: 'personal-data.exported',
        categories: preview.items.map((row) => row.category),
        previewId: preview.id,
      });
      return {
        schemaVersion: 1,
        exportedAt: new Date(this.now()).toISOString(),
        scope: 'SELECTED_PERSONAL_FIELDS',
        records,
        excluded: [...retainedPersonalData],
      };
    });
  }
  clear(
    input: { id: string; digest: string; humanReviewed: true },
    context: PersonalDataContext,
  ): object {
    return this.records.transaction(() => {
      const preview = this.current(input, 'CLEAR', context);
      for (const item of preview.items) this.records.clear(item.category, item.revision);
      context.signal?.throwIfAborted();
      this.records.consumePreview(preview.id);
      this.records.audit({
        operation: 'personal-data.cleared',
        items: preview.items.map(({ category, revision, count }) => ({
          category,
          previousRevision: revision,
          count,
        })),
        previewId: preview.id,
      });
      return {
        cleared: preview.items.map((row) => row.category),
        retained: [...retainedPersonalData],
        erasedFromBackups: false,
      };
    });
  }
}
