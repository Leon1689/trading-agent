import { BrokerChecksSchema, checksMatch } from './broker-probe.ts';
import { DailyAttributionSchema, DailyContributionSchema } from './daily-attribution.ts';
import { z } from 'zod';
import { accountIdSchema } from './account-id.ts';
import {
  HoldingsContributionRecordSchema,
  HoldingsContributionVersionsSchema,
  HoldingsContributionSummarySchema,
} from './holdings-contribution.ts';
export { accountIdSchema } from './account-id.ts';
export const accountRecordIdSchema = z.string().min(1).max(160);
export const captureAccountSchema = z.object({ accountId: accountIdSchema }).strict();
export const getAccountSnapshotSchema = z
  .object({ id: accountRecordIdSchema, accountId: accountIdSchema.optional() })
  .strict();
export const accountSnapshotInputSchema = z
  .object({ accountId: accountIdSchema, snapshotId: accountRecordIdSchema.optional() })
  .strict();
export const accountPageSchema = z
  .object({
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().nonnegative().optional(),
  })
  .strict();
const instant = z.iso.datetime({ offset: true });
const document = z.record(z.string(), z.json());
export const accountSnapshotPayloadSchema = z
  .object({
    accountId: accountIdSchema,
    positions: z.array(document).max(10000),
    cash: z.array(document).max(1000),
  })
  .catchall(z.json());
export const brokerSnapshotEnvelopeSchema = z
  .object({
    source: z.string().trim().min(1).max(300),
    mode: z.enum(['live', 'synthetic']),
    asOf: instant.nullable(),
    receivedAt: instant,
    data: accountSnapshotPayloadSchema,
    missing: z.array(z.string()).default([]),
  })
  .catchall(z.json());
export const brokerAccountListSchema = z
  .object({
    checks: BrokerChecksSchema.optional(),
    source: z.string().trim().min(1).max(300),
    mode: z.enum(['live', 'synthetic']),
    asOf: instant.nullable(),
    receivedAt: instant,
    data: z
      .array(
        z.object({
          accountId: accountIdSchema,
          currency: z
            .string()
            .regex(/^[A-Z]{3}$/)
            .nullable()
            .default(null),
          accountType: z.string().nullable().default(null),
        }),
      )
      .max(1000),
    missing: z.array(z.string()).default([]),
    accessMode: z.literal('READ_ONLY').default('READ_ONLY'),
  })
  .refine((value) => checksMatch(value.checks, value.data.length, value.source, value.mode));
export const savedAccountSnapshotSchema = z
  .object({
    id: accountRecordIdSchema,
    revision: z.number().int().positive(),
    updatedAt: instant.optional(),
    immutable: z.literal(true),
    accountId: accountIdSchema.optional(),
    source: z.string().nullable().optional(),
    mode: z.string().optional(),
    asOf: instant.nullable().optional(),
    receivedAt: instant.nullable().optional(),
    data: accountSnapshotPayloadSchema.extend({
      cash: z.array(document).max(1000).nullable().optional(),
    }),
    missing: z.array(z.string()).optional(),
  })
  .catchall(z.json());
export const holdingsReportRecordSchema = z
  .object({
    id: accountRecordIdSchema,
    revision: z.number().int().positive(),
    requiredScopes: z.array(z.string()).default(['broker', 'portfolio', 'market']),
    dailyContribution: DailyContributionSchema.optional(),
    importedDailyContribution: DailyAttributionSchema.optional(),
    importedContribution: HoldingsContributionRecordSchema.optional(),
    contributionVersions: HoldingsContributionVersionsSchema.optional(),
    contributionSummary: HoldingsContributionSummarySchema.optional(),
  })
  .catchall(z.json())
  .superRefine((report, ctx) => {
    const native = report.dailyContribution;
    const manual = report.importedDailyContribution;
    const proof = report.importedContribution;
    const fail = (): void =>
      ctx.addIssue({
        code: 'custom',
        message: 'Daily evidence must match its immutable account, source and snapshot.',
      });
    if (
      native?.status === 'RECONCILED' &&
      (native.sourceKind === 'HUMAN_IMPORTED_UNVERIFIED' ||
        native.accountId !== report.accountId ||
        native.snapshotId !== report.snapshotId)
    )
      fail();
    if (
      manual &&
      (!proof?.evidence.dailyDetails ||
        manual.sourceKind !== 'HUMAN_IMPORTED_UNVERIFIED' ||
        manual.accountId !== report.accountId ||
        manual.snapshotId !== report.snapshotId ||
        manual.snapshotRevision !== proof.snapshotRevision ||
        manual.sourceId !== proof.evidence.sourceId ||
        manual.evaluatedAt !== proof.importedAt)
    )
      fail();
  });
