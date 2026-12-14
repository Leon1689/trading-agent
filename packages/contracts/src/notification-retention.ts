import { pageInteger, consistentPage } from './http-parameters.ts';
import { z } from 'zod';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const RetentionDaysSchema = z.union([
  z.literal(7),
  z.literal(30),
  z.literal(90),
  z.literal(365),
  z.null(),
]);
export const NotificationPolicySchema = z.strictObject({
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  days: RetentionDaysSchema,
});
export const NotificationQuerySchema = z.strictObject({
  view: z.enum(['active', 'archived']).default('active'),
  filter: z.enum(['all', 'unread', 'read']).default('all'),
  limit: pageInteger(1, 200).default(50),
  offset: pageInteger(0, Number.MAX_SAFE_INTEGER).default(0),
});
/** Preserve producer-specific fields; retention only owns archive metadata. */
export const RetentionNoticeSchema = z.looseObject({
  id,
  revision,
  read: z.boolean(),
  updatedAt: z.iso.datetime(),
  archivedAt: z.iso.datetime().nullable().optional(),
});
export const NotificationPageSchema = z
  .strictObject({
    items: z.array(RetentionNoticeSchema).max(200),
    total: z.number().int().nonnegative(),
    limit: z.number().int().min(1).max(200),
    offset: z.number().int().nonnegative(),
    hasMore: z.boolean(),
  })
  .refine(consistentPage);
export const RetentionPreviewSchema = z.strictObject({
  policyRevision: NotificationPolicySchema.shape.revision,
  days: RetentionDaysSchema,
  preparedAt: z.iso.datetime(),
  cutoff: z.iso.datetime().nullable(),
  expiresAt: z.iso.datetime(),
  items: z.array(z.strictObject({ id, revision, lastChangedAt: z.iso.datetime() })).max(100),
  totalEligible: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});
export const RetentionApplySchema = z.strictObject({
  policyRevision: NotificationPolicySchema.shape.revision,
  preparedAt: z.iso.datetime(),
  items: z
    .array(z.strictObject({ id, revision }))
    .min(1)
    .max(100)
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      'Duplicate notification.',
    ),
});
export const RetentionApplyResultSchema = z.strictObject({
  archived: z.number().int().min(1).max(100),
});
export const NoticeRestoreSchema = z.strictObject({ id, revision });
export type NotificationPolicy = z.infer<typeof NotificationPolicySchema>;
export type NotificationQuery = z.infer<typeof NotificationQuerySchema>;
export type RetentionNotice = z.infer<typeof RetentionNoticeSchema>;
export type NotificationPage = z.infer<typeof NotificationPageSchema>;
export type RetentionPreview = z.infer<typeof RetentionPreviewSchema>;
export type RetentionApply = z.infer<typeof RetentionApplySchema>;
