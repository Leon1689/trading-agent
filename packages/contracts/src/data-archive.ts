import { z } from 'zod';

const relativePath = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (value) =>
      !value.includes('\\') &&
      !value.includes('\0') &&
      !value.startsWith('/') &&
      value.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
  );
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const table = z.strictObject({
  name: z.string(),
  rows: z.number().int().nonnegative(),
  dataSha256: hash,
  primaryKeysSha256: hash,
  columnsSha256: hash,
});
export const DatabaseArchiveEvidenceSchema = z.strictObject({
  userVersion: z.string(),
  schemaSha256: hash,
  tables: z.array(table),
});
export const DataArchiveManifestSchema = z.strictObject({
  format: z.literal('trading-agent-data-v1'),
  createdAt: z.iso.datetime(),
  applicationVersion: z.string().min(1),
  layout: z.enum(['STANDALONE', 'LEGACY']),
  roots: z
    .array(
      z.strictObject({
        name: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
        source: z.string().min(1),
      }),
    )
    .min(1),
  directories: z.array(relativePath),
  files: z
    .array(
      z.strictObject({
        path: relativePath,
        size: z.number().int().nonnegative(),
        sha256: hash,
        executable: z.boolean(),
        database: DatabaseArchiveEvidenceSchema.optional(),
        jsonlLines: z.number().int().nonnegative().optional(),
      }),
    )
    .min(2),
});
export type DataArchiveManifest = z.infer<typeof DataArchiveManifestSchema>;
export const BackupInputSchema = z.strictObject({
  home: z.string().min(1),
  destination: z.string().min(1),
  offlineConfirmed: z.literal(true),
  layout: z.enum(['STANDALONE', 'LEGACY']).default('STANDALONE'),
  extraRoots: z
    .array(
      z.strictObject({
        name: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
        path: z.string().min(1),
      }),
    )
    .default([]),
});
