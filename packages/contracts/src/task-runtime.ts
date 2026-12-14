import { LedgerOpeningCoverageSchema, LedgerOpeningAuditSchema } from './options-ledger.ts';
import { z } from 'zod';
import { TaskDocumentSchema } from './trading-tasks.ts';
import { StrategyHeadSchema, StrategyVersionSchema } from './trading-library.ts';

export const TaskStrategyHeadSchema = StrategyHeadSchema.extend({
  revision: z.number().int().positive(),
});
export const TaskStrategySaveSchema = z.strictObject({
  strategyId: z.string().min(1).max(160).optional(),
  expectedVersion: z.number().int().nonnegative().optional(),
  fields: TaskDocumentSchema,
  parameterSources: StrategyVersionSchema.shape.parameterSources,
  parameterOrigins: StrategyVersionSchema.shape.parameterOrigins,
  requiredScopes: StrategyVersionSchema.shape.requiredScopes,
  status: StrategyVersionSchema.shape.status,
  running: z.literal(false),
});
const scalar = z.union([z.number().finite(), z.string().regex(/^-?\d+(?:\.\d+)?$/)]);
export const TaskLedgerViewSchema = z.object({
  revision: z.number().int().nonnegative(),
  rows: z
    .array(
      z
        .object({
          symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/),
          shares: scalar.nullable(),
          nominalTotal: scalar.nullable(),
          netPremium: scalar,
          positionKnown: z.boolean(),
          openingCoverage: LedgerOpeningCoverageSchema.nullable().optional(),
          openingCoverageAudit: LedgerOpeningAuditSchema.optional(),
        })
        .refine(
          (row) => !row.positionKnown || (row.shares !== null && row.nominalTotal !== null),
          'Known positions require shares and nominal cost',
        ),
    )
    .max(20000),
});
export const TaskProviderEnvelopeSchema = z.object({
  source: z.string().nullable(),
  asOf: z.string().nullable(),
  receivedAt: z.string().nullable().optional(),
  nextCursor: z.string().max(2000).nullable().optional(),
  mode: z.string().optional(),
  missing: z.array(z.string()).optional(),
  complete: z.boolean().optional(),
  priceBasis: z.string().nullable().optional(),
  data: z.json(),
});
export const TaskSnapshotSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  immutable: z.literal(true),
  source: z.string().nullable(),
  asOf: z.string().nullable(),
  receivedAt: z.string().nullable(),
  data: TaskDocumentSchema,
  missing: z.array(z.string()).optional(),
  mode: z.string().optional(),
  environment: z.enum(['PAPER', 'LIVE', 'LOCAL_SIM', 'UNKNOWN']).optional(),
});
export const DailySnapshotSchema = TaskSnapshotSchema.extend({
  revision: z.number().int().positive().safe().optional(),
});
export const TaskTextFileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  content: z.string(),
  mimeType: z.string().min(1),
  checksum: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  pdf: z
    .object({
      parser: z.literal('pdfjs-dist'),
      parserVersion: z.string().min(1),
      pageCount: z.number().int().positive(),
      status: z.enum(['TEXT', 'NO_TEXT']),
    })
    .optional(),
});
export const TaskParsedFileSchema = z.object({ id: z.string().min(1), parsed: z.unknown() });
