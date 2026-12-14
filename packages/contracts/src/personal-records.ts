import { z } from 'zod';
export const PersonalRecordKindSchema = z.enum(['CHAT', 'FILE', 'WATCHLIST']);
const id = z.string().min(1).max(160);
const revision = z.number().int().positive().safe();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const access = z.strictObject({
  kind: PersonalRecordKindSchema,
  allowedScopes: z.array(z.enum(['portfolio', 'files'])).max(1),
});
export const PersonalRecordQuerySchema = access.extend({
  offset: z.number().int().nonnegative().safe().max(10000000),
});
const target = { id, revision };
export const PersonalRecordPrepareSchema = access.extend({
  ...target,
  action: z.enum(['EXPORT', 'REMOVE']),
});
const entry = z.strictObject({
  ...target,
  label: z.string(),
  updatedAt: z.iso.datetime(),
  trashed: z.boolean(),
});
export const PersonalRecordPageSchema = z.strictObject({
  kind: PersonalRecordKindSchema,
  offset: PersonalRecordQuerySchema.shape.offset,
  items: z.array(entry).max(10),
  hasMore: z.boolean(),
});
const ticket = z.strictObject({
  nonce: z.uuid(),
  issuedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  digest,
});
export const PersonalRecordPreviewSchema = z
  .strictObject({
    ...entry.shape,
    kind: PersonalRecordKindSchema,
    action: PersonalRecordPrepareSchema.shape.action,
    blockers: z.array(z.enum(['TRASH_FIRST', 'BUSY', 'LINKED', 'NATIVE', 'UNMANAGED'])),
    ticket: ticket.nullable(),
  })
  .refine((row) => (row.blockers.length === 0) === (row.ticket !== null));
export const PersonalRecordConfirmSchema = PersonalRecordPrepareSchema.extend({
  ticket,
  humanReviewed: z.literal(true),
});
const exported = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('CHAT'),
    ...target,
    title: z.string(),
    deleted: z.boolean(),
    messages: z.array(
      z.strictObject({ role: z.string(), content: z.string(), createdAt: z.string().optional() }),
    ),
  }),
  z
    .strictObject({
      kind: z.literal('FILE'),
      ...target,
      name: z.string(),
      mimeType: z.string(),
      bytes: z.number().int().nonnegative(),
      checksum: digest,
      content: z.string().optional(),
      dataBase64: z.string().optional(),
    })
    .refine((row) => (row.content !== undefined) !== (row.dataBase64 !== undefined)),
  z.strictObject({
    kind: z.literal('WATCHLIST'),
    ...target,
    title: z.string(),
    platform: z.string().optional(),
    marketId: z.string().optional(),
    symbol: z.string().optional(),
  }),
]);
export const PersonalRecordExportSchema = z.strictObject({
  action: z.literal('EXPORT'),
  scope: z.literal('ONE_LOCAL_RECORD'),
  exportedAt: z.iso.datetime(),
  record: exported,
});
export const PersonalRecordRemovalSchema = z.strictObject({
  action: z.literal('REMOVE'),
  kind: PersonalRecordKindSchema,
  ...target,
  erasedFromBackups: z.literal(false),
  retainedAudit: z.literal(true),
});
export type PersonalRecordKind = z.infer<typeof PersonalRecordKindSchema>;
export type PersonalRecordQuery = z.infer<typeof PersonalRecordQuerySchema>;
export type PersonalRecordPage = z.infer<typeof PersonalRecordPageSchema>;
export type PersonalRecordPrepare = z.infer<typeof PersonalRecordPrepareSchema>;
export type PersonalRecordPreview = z.infer<typeof PersonalRecordPreviewSchema>;
export type PersonalRecordConfirm = z.infer<typeof PersonalRecordConfirmSchema>;
export type PersonalRecordExport = z.infer<typeof PersonalRecordExportSchema>;
export type PersonalRecordRemoval = z.infer<typeof PersonalRecordRemovalSchema>;
