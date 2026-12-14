import {
  PersonalRecordQuerySchema,
  PersonalRecordPrepareSchema,
  PersonalRecordConfirmSchema,
  PersonalRecordPageSchema,
  PersonalRecordPreviewSchema,
  PersonalRecordExportSchema,
  PersonalRecordRemovalSchema,
} from '../../contracts/src/personal-records.ts';
import type {
  PersonalRecordQuery,
  PersonalRecordPage,
  PersonalRecordPrepare,
  PersonalRecordPreview,
  PersonalRecordConfirm,
  PersonalRecordExport,
  PersonalRecordRemoval,
} from '../../contracts/src/personal-records.ts';
import { removalBlockers } from '../../domain/src/personal-records.ts';
import { TradingError, assertTrading } from '../../domain/src/trading-error.ts';
export interface PersonalRecordContext {
  authority: 'HUMAN_UI';
  humanSessionId: string;
  signal?: AbortSignal;
}
export type PersonalRecordState = PersonalRecordPage['items'][number] & {
  fingerprint: string;
  managed: boolean;
  running: boolean;
  native: boolean;
  record: PersonalRecordExport['record'];
};
export interface PersonalRecordRepository {
  page(input: PersonalRecordQuery): PersonalRecordPage;
  read(input: PersonalRecordPrepare): PersonalRecordState;
  linked(input: PersonalRecordPrepare): boolean;
  remove(input: PersonalRecordPrepare): void;
  used(nonce: string): boolean;
  receipt(input: PersonalRecordConfirm): void;
  transaction<T>(work: () => T): T;
  sign(value: string, key: string): string;
  nonce(): string;
  now(): number;
}
const lifetime = 300000;
function guard(
  input: Pick<PersonalRecordQuery, 'kind' | 'allowedScopes'>,
  context: PersonalRecordContext,
): void {
  context.signal?.throwIfAborted();
  assertTrading(
    context.authority === 'HUMAN_UI' &&
      typeof context.humanSessionId === 'string' &&
      context.humanSessionId.length > 0,
    'HUMAN_REQUIRED',
    '请在已登录的设置页核对。',
    403,
  );
  assertTrading(
    input.allowedScopes.length === 1 &&
      input.allowedScopes[0] === (input.kind === 'FILE' ? 'files' : 'portfolio'),
    'PERSONAL_RECORD_SCOPE_REQUIRED',
    '请单独允许查看本地记录。',
    403,
  );
}
function changed(): never {
  throw new TradingError(
    'PERSONAL_RECORD_STALE',
    '记录、引用、登录或确认已变化，请重新查看并预览。',
    409,
  );
}
export class PersonalRecordService {
  private readonly port: PersonalRecordRepository;
  constructor(port: PersonalRecordRepository) {
    this.port = port;
  }
  list(input: PersonalRecordQuery, context: PersonalRecordContext): PersonalRecordPage {
    const query = PersonalRecordQuerySchema.parse(input);
    guard(query, context);
    return this.port.transaction(() => PersonalRecordPageSchema.parse(this.port.page(query)));
  }
  private inspect(
    input: PersonalRecordPrepare,
    context: PersonalRecordContext,
    nonce: string,
    issuedAt: string,
  ): { preview: PersonalRecordPreview; state: PersonalRecordState } {
    const state = this.port.read(input);
    if (
      state.revision !== input.revision ||
      state.id !== input.id ||
      state.record.kind !== input.kind
    )
      changed();
    const blockers =
      input.action === 'REMOVE'
        ? removalBlockers({ ...state, kind: input.kind, linked: this.port.linked(input) })
        : [];
    const expiresAt = new Date(Date.parse(issuedAt) + lifetime).toISOString();
    const body = {
      kind: input.kind,
      action: input.action,
      id: state.id,
      revision: state.revision,
      label: state.label,
      updatedAt: state.updatedAt,
      trashed: state.trashed,
      blockers,
    };
    const digest = this.port.sign(
      JSON.stringify(['personal-record-v1', nonce, issuedAt, expiresAt, body, state.fingerprint]),
      context.humanSessionId,
    );
    return {
      state,
      preview: PersonalRecordPreviewSchema.parse({
        ...body,
        ticket: blockers.length ? null : { nonce, issuedAt, expiresAt, digest },
      }),
    };
  }
  prepare(input: PersonalRecordPrepare, context: PersonalRecordContext): PersonalRecordPreview {
    const target = PersonalRecordPrepareSchema.parse(input);
    guard(target, context);
    return this.port.transaction(
      () =>
        this.inspect(target, context, this.port.nonce(), new Date(this.port.now()).toISOString())
          .preview,
    );
  }
  private confirm<T>(
    input: PersonalRecordConfirm,
    action: PersonalRecordPrepare['action'],
    context: PersonalRecordContext,
    work: (state: PersonalRecordState, now: number) => T,
  ): T {
    const target = PersonalRecordConfirmSchema.parse(input);
    guard(target, context);
    return this.port.transaction(() => {
      const { nonce, issuedAt, expiresAt, digest } = target.ticket;
      const now = this.port.now();
      if (
        target.action !== action ||
        now < Date.parse(issuedAt) ||
        now >= Date.parse(expiresAt) ||
        Date.parse(expiresAt) - Date.parse(issuedAt) !== lifetime ||
        this.port.used(nonce)
      )
        changed();
      const { state, preview } = this.inspect(target, context, nonce, issuedAt);
      if (
        !preview.ticket ||
        preview.ticket.digest !== digest ||
        preview.ticket.expiresAt !== expiresAt
      )
        changed();
      const result = work(state, now);
      context.signal?.throwIfAborted();
      this.port.receipt(target);
      context.signal?.throwIfAborted();
      return result;
    });
  }
  export(input: PersonalRecordConfirm, context: PersonalRecordContext): PersonalRecordExport {
    return this.confirm(input, 'EXPORT', context, (state, now) =>
      PersonalRecordExportSchema.parse({
        action: 'EXPORT',
        scope: 'ONE_LOCAL_RECORD',
        record: state.record,
        exportedAt: new Date(now).toISOString(),
      }),
    );
  }
  remove(input: PersonalRecordConfirm, context: PersonalRecordContext): PersonalRecordRemoval {
    return this.confirm(input, 'REMOVE', context, (state) => {
      const { kind, id, revision } = state.record;
      this.port.remove({
        kind,
        id,
        revision,
        action: 'REMOVE',
        allowedScopes: input.allowedScopes,
      });
      return PersonalRecordRemovalSchema.parse({
        action: 'REMOVE',
        kind,
        id,
        revision,
        erasedFromBackups: false,
        retainedAudit: true,
      });
    });
  }
}
