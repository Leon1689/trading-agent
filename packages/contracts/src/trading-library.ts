import { AccessScopeSchema as scope } from './access-scopes.ts';
import { z } from 'zod';
import { StrategyParameterOriginsSchema } from './strategy-clarification.ts';
import { TaskDocumentSchema } from './trading-tasks.ts';

const id = z.string().min(1).max(160);
const scopes = z.array(scope);
const source = z.strictObject({
  label: z.string(),
  source: z.string().nullable(),
  asOf: z.string().nullable(),
});
export const LibraryListSchema = z.strictObject({
  limit: z.number().int().min(1).max(200).default(100),
  offset: z.number().int().nonnegative().default(0),
});
export const LibraryIdSchema = z.strictObject({ id });
export const StrategyLibraryListSchema = LibraryListSchema.extend({
  state: z.enum(['ACTIVE', 'ARCHIVED', 'ALL']).default('ACTIVE'),
});
export const StrategyHeadSchema = z
  .object({ id, version: z.number().int().positive(), versionId: id, requiredScopes: scopes })
  .passthrough();
export const StrategyVersionSchema = z
  .object({
    id,
    strategyId: id,
    originChatId: id.optional(),
    version: z.number().int().positive(),
    fields: TaskDocumentSchema,
    parameterSources: z.record(z.string(), z.enum(['USER', 'PROPOSED'])),
    parameterOrigins: StrategyParameterOriginsSchema.optional(),
    requiredScopes: scopes,
    status: z.enum(['READY', 'NEEDS_INPUT']),
    running: z.literal(false),
  })
  .passthrough();
export const BacktestArchiveInputSchema = z.strictObject({
  strategyVersionId: id.nullable(),
  input: TaskDocumentSchema,
  output: TaskDocumentSchema,
  sources: z.array(source),
  dataAuthority: z.enum(['USER_SUPPLIED_SERIES', 'PROVIDER_HISTORY', 'USER_SUPPLIED_RULE_DATA']),
  requiredScopes: scopes,
});
const hash = z.string().regex(/^[a-f0-9]{64}$/);
export const BacktestArchiveRecordSchema = z
  .object({
    ...BacktestArchiveInputSchema.shape,
    id,
    createdAt: z.string().datetime(),
    immutable: z.literal(true),
    manifest: z.strictObject({
      algorithm: z.literal('sha256'),
      inputHash: hash,
      outputHash: hash,
      series: z.array(
        z.strictObject({
          symbol: z.string(),
          observations: z.number().int().min(2),
          from: z.string(),
          to: z.string(),
          hash,
        }),
      ),
    }),
  })
  .passthrough();
export const ArchivedSeriesSchema = z.record(
  z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/),
  z
    .array(
      z.strictObject({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        adjustedClose: z.number().finite().positive(),
      }),
    )
    .min(2),
);
