import { dailyAttribution } from '../../application/src/daily-attribution.ts';
import type { AccountListEnvelope, BrokerSnapshotEnvelope } from '../../domain/src/accounts.ts';
import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { AccountReadService } from '../../application/src/accounts.ts';
import { summarizeHoldingsContribution } from '../../domain/src/holdings-contribution.ts';
import { HoldingsContributionService } from '../../application/src/holdings-contribution.ts';
import {
  HoldingsContributionInputSchema,
  HoldingsContributionIndexSchema,
} from '../../contracts/src/holdings-contribution.ts';
import type { HoldingsContributionInput } from '../../contracts/src/holdings-contribution.ts';
import {
  accountIdSchema,
  accountPageSchema,
  accountRecordIdSchema,
  accountSnapshotInputSchema,
  brokerAccountListSchema,
  brokerSnapshotEnvelopeSchema,
  captureAccountSchema,
  getAccountSnapshotSchema,
  holdingsReportRecordSchema,
  savedAccountSnapshotSchema,
} from '../../contracts/src/accounts.ts';
import { assertSnapshotIdentity, snapshotQuality } from '../../domain/src/accounts.ts';
import type {
  AccountReadContext,
  AccountReadPorts,
  AccountSnapshot,
  HoldingsReportRecord,
} from '../../domain/src/accounts.ts';

export interface AccountReadStore {
  get(kind: string, id: string): unknown;
  transaction<T>(work: () => T): T;
  append(event: object): void;
  require(kind: string, id: string): unknown;
  list(kind: string, page: { limit: number; offset: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
}
export function createAccountServices(input: {
  store: AccountReadStore;
  broker: {
    accounts(signal?: AbortSignal): Promise<unknown>;
    snapshot(
      accountId: string,
      signal?: AbortSignal,
      correlation?: RequestCorrelation,
    ): Promise<unknown>;
  };
  allowedAccountIds(): readonly string[];
  listLimit: number;
  fail: AccountReadPorts['fail'];
}): AccountServices {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.fail(
        code,
        '账户输入、来源或持久记录结构无效。',
        code === 'INVALID_INPUT' ? 400 : 502,
      );
    return result.data;
  };
  const savedSnapshot = (value: unknown): AccountSnapshot => {
    const record = parse(savedAccountSnapshotSchema, value, 'SNAPSHOT_RECORD_INVALID');
    const accountId = record.accountId ?? record.data.accountId;
    assertSnapshotIdentity(accountId, record.data, input.fail);
    const verifiedSource = typeof record.source === 'string' && record.source.trim().length > 0;
    const mode =
      verifiedSource && (record.mode === 'live' || record.mode === 'synthetic')
        ? record.mode
        : 'unknown';
    return {
      ...record,
      accountId,
      source: verifiedSource ? record.source! : null,
      mode,
      asOf: record.asOf ?? null,
      receivedAt: record.receivedAt ?? null,
      missing: [
        ...new Set([
          ...(record.missing ?? []),
          ...(mode === 'unknown' ? ['snapshot_source_authority_unknown'] : []),
          ...(!Array.isArray(record.data.cash) ? ['cash_unavailable_in_historical_snapshot'] : []),
        ]),
      ],
      inputAuthority:
        mode === 'synthetic'
          ? 'SYNTHETIC_FIXTURE'
          : mode === 'live'
            ? 'BROKER_REPORTED'
            : 'UNKNOWN',
      strategyLedgerUpdated: false,
      quality: snapshotQuality(mode),
    };
  };
  const digest = (value: HoldingsContributionInput): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const report = (value: unknown): HoldingsReportRecord => {
    const record = parse(holdingsReportRecordSchema, value, 'REPORT_RECORD_INVALID');
    const contribution = record.importedContribution;
    const daily = record.dailyContribution;
    if (daily?.status === 'RECONCILED') {
      const snapshot = savedSnapshot(input.store.require('snapshot', daily.snapshotId));
      const verified = dailyAttribution(snapshot, Date.parse(daily.evaluatedAt));
      if (
        daily.snapshotId !== record.snapshotId ||
        daily.accountId !== record.accountId ||
        daily.sourceKind === 'HUMAN_IMPORTED_UNVERIFIED' ||
        JSON.stringify(daily) !== JSON.stringify(verified)
      )
        throw input.fail('REPORT_RECORD_INVALID', '每日简报与固定来源或快照版本不一致。', 502);
    }
    if (record.importedDailyContribution !== undefined)
      throw input.fail('REPORT_RECORD_INVALID', '人工损益须从原始材料重新核对。', 502);
    if (contribution) {
      const original = parse(
        holdingsReportRecordSchema,
        input.store.require('holdingsReport', contribution.sourceReportId),
        'REPORT_RECORD_INVALID',
      );
      const snapshot = savedSnapshot(
        input.store.require('snapshot', contribution.evidence.snapshotId),
      );
      if (
        digest(contribution.evidence) !== contribution.evidenceSha256 ||
        original.revision !== contribution.sourceReportRevision ||
        snapshot.revision !== contribution.snapshotRevision ||
        record.accountId !== contribution.evidence.accountId ||
        record.snapshotId !== contribution.evidence.snapshotId ||
        snapshot.accountId !== record.accountId ||
        original.accountId !== record.accountId ||
        original.snapshotId !== record.snapshotId
      )
        throw input.fail('REPORT_RECORD_INVALID', '收益材料的固定来源或内容指纹无效。', 502);
      const importedDaily = contribution.evidence.dailyDetails
        ? dailyAttribution(snapshot, Date.parse(contribution.importedAt), contribution.evidence)
        : null;
      if (importedDaily && importedDaily.status !== 'RECONCILED')
        throw input.fail('REPORT_RECORD_INVALID', '导入日损益与固定证据不一致。', 502);
      const positions = parse(
        z.array(z.object({ instrumentId: z.string(), currency: z.string().regex(/^[A-Z]{3}$/) })),
        snapshot.data.positions,
        'REPORT_RECORD_INVALID',
      );
      return parse(
        holdingsReportRecordSchema,
        {
          ...record,
          contributionSummary: summarizeHoldingsContribution(contribution.evidence, positions),
          ...(importedDaily ? { importedDailyContribution: importedDaily } : {}),
        },
        'REPORT_RECORD_INVALID',
      );
    }
    return record;
  };
  const service = new AccountReadService({
    broker: {
      accounts: async (signal) =>
        parse(
          brokerAccountListSchema,
          await input.broker.accounts(signal),
          'ACCOUNT_SOURCE_INVALID',
        ),
      snapshot: async (accountId, signal, correlation) =>
        parse(
          brokerSnapshotEnvelopeSchema,
          await input.broker.snapshot(accountId, signal, correlation),
          'SNAPSHOT_SOURCE_INVALID',
        ),
    },
    snapshots: {
      require: (id) => savedSnapshot(input.store.require('snapshot', id)),
      list: (page) => input.store.list('snapshot', page).map(savedSnapshot),
      create: (value) => savedSnapshot(input.store.put('snapshot', randomUUID(), value, 0)),
    },
    reports: {
      require: (id) => report(input.store.require('holdingsReport', id)),
      list: (page) => input.store.list('holdingsReport', page).map(report),
    },
    allowedAccountIds: () =>
      parse(z.array(accountIdSchema), input.allowedAccountIds(), 'ACCOUNT_CONFIGURATION_INVALID'),
    fail: input.fail,
  });
  const context = (value?: AccountReadContext): AccountReadContext => value ?? { actor: 'human' };
  const contributions = new HoldingsContributionService({
    readReport: (id, value) => service.getReport(id, value),
    readSnapshot: (id, accountId, value) => service.getSnapshot({ id, accountId }, value),
    now: () => Date.now(),
    digest,
    fail: input.fail,
    save: (source, contribution) =>
      input.store.transaction(() => {
        const id =
          'contribution-' +
          createHash('sha256')
            .update(source.id + ':' + source.revision + ':' + contribution.evidenceSha256)
            .digest('hex');
        const existing = input.store.get('holdingsReport', id);
        if (existing) return report(existing);
        const raw = input.store.get('holdingsContributionIndex', source.id);
        const index = raw
          ? parse(HoldingsContributionIndexSchema, raw, 'REPORT_RECORD_INVALID')
          : { revision: 0, versions: [] };
        if (index.versions.length >= 50)
          throw input.fail('CONTRIBUTION_LIMIT', '单份简报最多保留50份收益材料。', 409);
        const {
          id: _id,
          revision: _revision,
          updatedAt: _updated,
          contributionVersions: _versions,
          ...body
        } = source;
        const created = report(
          input.store.put('holdingsReport', id, { ...body, importedContribution: contribution }, 0),
        );
        input.store.put(
          'holdingsContributionIndex',
          source.id,
          {
            versions: [
              ...index.versions,
              { id, importedAt: contribution.importedAt, sourceId: contribution.evidence.sourceId },
            ],
          },
          index.revision,
        );
        input.store.append({
          type: 'holdings.contribution.imported',
          reportId: id,
          sourceReportId: source.id,
          sourceRevision: source.revision,
          snapshotId: contribution.evidence.snapshotId,
          accountId: contribution.evidence.accountId,
          evidenceSha256: contribution.evidenceSha256,
          requiredScopes: source.requiredScopes,
        });
        return created;
      }),
  });
  const page = (value: unknown): { limit: number; offset: number } => {
    const parsed = parse(accountPageSchema, value, 'INVALID_INPUT');
    return { limit: parsed.limit ?? input.listLimit, offset: parsed.offset ?? 0 };
  };
  return Object.freeze({
    accounts: Object.freeze({
      list: (signal?: AbortSignal, value?: AccountReadContext) =>
        service.list({ ...context(value), signal: signal ?? value?.signal }),
      read: (args: unknown, value?: AccountReadContext) =>
        service.read(parse(captureAccountSchema, args, 'INVALID_INPUT'), context(value)),
      capture: (args: unknown, value?: AccountReadContext) =>
        service.capture(parse(captureAccountSchema, args, 'INVALID_INPUT'), context(value)),
      snapshot: (args: unknown, value?: AccountReadContext) =>
        service.snapshot(parse(accountSnapshotInputSchema, args, 'INVALID_INPUT'), context(value)),
      listSnapshots: (args: unknown = {}, value?: AccountReadContext) =>
        service.listSnapshots(page(args), context(value)),
      getSnapshot: (args: unknown, value?: AccountReadContext) =>
        service.getSnapshot(parse(getAccountSnapshotSchema, args, 'INVALID_INPUT'), context(value)),
    }),
    holdingsReports: Object.freeze({
      list: (args: unknown = {}, value?: AccountReadContext) =>
        service.listReports(page(args), context(value)),
      get: (id: unknown, value?: AccountReadContext) => {
        const record = service.getReport(
          parse(accountRecordIdSchema, id, 'INVALID_INPUT'),
          context(value),
        );
        const raw = input.store.get('holdingsContributionIndex', record.id);
        if (raw) {
          const index = parse(HoldingsContributionIndexSchema, raw, 'REPORT_RECORD_INVALID');
          for (const version of index.versions) {
            const child = report(input.store.require('holdingsReport', version.id));
            const imported = parse(
              holdingsReportRecordSchema,
              child,
              'REPORT_RECORD_INVALID',
            ).importedContribution;
            if (
              !imported ||
              imported.sourceReportId !== record.id ||
              imported.sourceReportRevision !== record.revision ||
              imported.importedAt !== version.importedAt ||
              imported.evidence.sourceId !== version.sourceId
            )
              throw input.fail('REPORT_RECORD_INVALID', '收益材料版本索引与固定来源不符。', 502);
          }
        }
        return raw
          ? {
              ...record,
              contributionVersions: parse(
                HoldingsContributionIndexSchema,
                raw,
                'REPORT_RECORD_INVALID',
              ).versions,
            }
          : record;
      },
      importContribution: (
        id: unknown,
        revision: unknown,
        evidence: unknown,
        value: AccountReadContext & { authority: 'HUMAN_UI' },
      ) =>
        contributions.import(
          parse(accountRecordIdSchema, id, 'INVALID_INPUT'),
          parse(z.number().int().positive().safe(), revision, 'INVALID_INPUT'),
          parse(HoldingsContributionInputSchema, evidence, 'INVALID_INPUT'),
          value,
        ),
    }),
  });
}

export type AccountServices = Readonly<{
  accounts: Readonly<{
    list: (signal?: AbortSignal, value?: AccountReadContext) => Promise<AccountListEnvelope>;
    read: (args: unknown, value?: AccountReadContext) => Promise<BrokerSnapshotEnvelope>;
    capture: (args: unknown, value?: AccountReadContext) => Promise<AccountSnapshot>;
    snapshot: (args: unknown, value?: AccountReadContext) => Promise<AccountSnapshot>;
    listSnapshots: (args?: unknown, value?: AccountReadContext) => Omit<AccountSnapshot, 'data'>[];
    getSnapshot: (args: unknown, value?: AccountReadContext) => AccountSnapshot;
  }>;
  holdingsReports: Readonly<{
    list: (args?: unknown, value?: AccountReadContext) => HoldingsReportRecord[];
    get: (id: unknown, value?: AccountReadContext) => HoldingsReportRecord;
    importContribution: (
      id: unknown,
      revision: unknown,
      evidence: unknown,
      context: AccountReadContext & { authority: 'HUMAN_UI' },
    ) => HoldingsReportRecord;
  }>;
}>;
