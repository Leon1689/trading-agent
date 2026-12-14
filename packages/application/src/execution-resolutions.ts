import { TradingError } from '../../domain/src/trading-error.ts';
type ResolvableObservation = ExecutionResolutionPreview['observation'];
import type { ReconciliationReport } from '../../domain/src/reconciliation.ts';
import type {
  ExecutionResolutionRecord,
  ExecutionResolutionPrepare,
  ExecutionResolutionPreview,
  ExecutionResolutionApply,
} from '../../contracts/src/execution-resolutions.ts';
export interface ExecutionResolutionContext {
  actor: 'human';
  humanSessionId: string;
  traceId: string;
  signal?: AbortSignal;
}
export interface ExecutionResolutionRepository {
  current(key: string): ExecutionResolutionRecord | null;
  save(
    record: ExecutionResolutionRecord,
    expectedRevision: number,
    context: ExecutionResolutionContext,
  ): void;
  savePreview(preview: ExecutionResolutionPreview, owner: string): void;
  readPreview(id: string): {
    preview: ExecutionResolutionPreview;
    owner: string;
    used: boolean;
    revision: number;
  };
  consumePreview(id: string, revision: number): void;
  transaction<T>(work: () => T): T;
}
export interface ExecutionResolutionPorts {
  records: ExecutionResolutionRepository;
  observation(key: string): ResolvableObservation | null;
  report(id: string): ReconciliationReport & { stale: boolean };
  now(): number;
  newId(): string;
  fingerprint(value: unknown): string;
}

/** Human decisions annotate immutable evidence; this service has no ledger or order write port. */
export class ExecutionResolutionService {
  private readonly ports: ExecutionResolutionPorts;
  constructor(ports: ExecutionResolutionPorts) {
    this.ports = ports;
  }
  private guard(scopes: readonly string[], context: ExecutionResolutionContext): void {
    context.signal?.throwIfAborted();
    if (
      context.actor !== 'human' ||
      !context.humanSessionId ||
      !scopes.includes('broker') ||
      !scopes.includes('ledger')
    )
      throw new TradingError('SCOPE_DENIED', '成交裁决需要本人会话及独立券商、账本权限。', 403);
  }
  private current(input: ExecutionResolutionPrepare): {
    observation: ResolvableObservation;
    prior: ExecutionResolutionRecord | null;
  } {
    const report = this.ports.report(input.reportId);
    const observation = this.ports.observation(input.key);
    const item =
      report.executionObservations?.items.find((row) => row.key === input.key) ??
      report.fixed?.observations.find((row) => row.key === input.key);
    const prior = this.ports.records.current(input.key);
    if (
      report.stale ||
      report.revision !== input.reportRevision ||
      !item ||
      !observation ||
      observation.identity.accountId !== report.accountId ||
      item.revision !== input.observationRevision ||
      observation.revision !== input.observationRevision ||
      (prior?.revision ?? 0) !== input.resolutionRevision
    )
      throw new TradingError(
        'EXECUTION_RESOLUTION_STALE',
        '报告、成交证据或裁决版本已变化，请重新生成报告并预览。',
        409,
      );
    if (input.action === 'SELECT') {
      if (
        observation.variants.length < 2 ||
        !observation.variants.some((row) => row.fingerprint === input.selectedFingerprint)
      )
        throw new TradingError(
          'EXECUTION_RESOLUTION_INVALID',
          '只能选择该冲突中已有的原始版本。',
          400,
        );
    } else if (input.selectedFingerprint !== null || !prior || prior.action !== 'SELECT')
      throw new TradingError('EXECUTION_RESOLUTION_INVALID', '没有可撤销的版本选择。', 409);
    return { observation, prior };
  }
  prepare(
    input: ExecutionResolutionPrepare,
    context: ExecutionResolutionContext,
  ): ExecutionResolutionPreview {
    this.guard(input.allowedScopes, context);
    return this.ports.records.transaction(() => {
      const { observation, prior } = this.current(input);
      const now = this.ports.now();
      const value = {
        id: this.ports.newId(),
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 300_000).toISOString(),
        reportId: input.reportId,
        reportRevision: input.reportRevision,
        observation,
        prior,
        action: input.action,
        selectedFingerprint: input.selectedFingerprint,
        note: input.note,
        authority: 'HUMAN_DECLARED' as const,
        ledgerUpdated: false as const,
        orderSubmissionEnabled: false as const,
      };
      const preview = { ...value, digest: this.ports.fingerprint(value) };
      this.guard(input.allowedScopes, context);
      this.ports.records.savePreview(preview, context.humanSessionId);
      return preview;
    });
  }
  apply(
    input: ExecutionResolutionApply,
    context: ExecutionResolutionContext,
  ): ExecutionResolutionRecord {
    this.guard(input.allowedScopes, context);
    if (input.humanReviewed !== true)
      throw new TradingError('CONFIRMATION_REQUIRED', '请先核对裁决差异。', 400);
    return this.ports.records.transaction(() => {
      const stored = this.ports.records.readPreview(input.id);
      const { digest, ...preview } = stored.preview;
      const now = this.ports.now();
      if (
        stored.owner !== context.humanSessionId ||
        stored.used ||
        input.digest !== digest ||
        this.ports.fingerprint(preview) !== digest ||
        now < Date.parse(preview.createdAt) ||
        now >= Date.parse(preview.expiresAt)
      )
        throw new TradingError(
          'EXECUTION_RESOLUTION_STALE',
          '裁决预览已失效、已使用或不属于当前本人会话。',
          409,
        );
      this.current({
        reportId: preview.reportId,
        reportRevision: preview.reportRevision,
        key: preview.observation.key,
        observationRevision: preview.observation.revision,
        resolutionRevision: preview.prior?.revision ?? 0,
        action: preview.action,
        selectedFingerprint: preview.selectedFingerprint,
        note: preview.note,
        allowedScopes: input.allowedScopes,
      });
      this.guard(input.allowedScopes, context);
      const record: ExecutionResolutionRecord = {
        key: preview.observation.key,
        revision: (preview.prior?.revision ?? 0) + 1,
        observationRevision: preview.observation.revision,
        action: preview.action,
        selectedFingerprint: preview.selectedFingerprint,
        note: preview.note,
        at: new Date(now).toISOString(),
        eventId: this.ports.newId(),
        authority: 'HUMAN_DECLARED',
      };
      this.ports.records.save(record, record.revision - 1, context);
      this.ports.records.consumePreview(input.id, stored.revision);
      return record;
    });
  }
}
