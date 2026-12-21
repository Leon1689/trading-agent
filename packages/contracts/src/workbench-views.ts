import { BrokerChecksSchema, checksMatch } from './broker-probe.ts';
import { ChatConstraintActionSchema } from './chat-context.ts';
import { AccountSelectionSchema } from './account-selection.ts';
import { AccountPolicySchema } from './account-activity.ts';
import { consistentPage } from './http-parameters.ts';
import { BacktestArchiveRecordSchema, StrategyVersionSchema } from './trading-library.ts';
import {
  OrderStateSchema,
  OrderRecordSchema,
  OrderEditRecordSchema,
  ReplacementPlanSchema,
  ReplacementOriginSchema,
} from './orders.ts';
import { z } from 'zod';
import { accountIdSchema } from './accounts.ts';
import {
  SettingsSchema,
  ResourceIdSchema,
  RevisionSchema,
  JsonObjectSchema,
  JsonValueSchema,
  OrderFieldsSchema,
} from './api.ts';

const id = ResourceIdSchema;
const revision = RevisionSchema;
const timestamp = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const dataRow = z.record(z.string(), JsonValueSchema);
const fields = { id, revision, updatedAt: timestamp.optional() };
export const ChatSchema = z
  .object({
    ...fields,
    title: z.string(),
    status: z.enum(['IDLE', 'RUNNING', 'FAILED', 'CANCELLED', 'COMPLETED']),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    messages: z
      .array(
        z
          .object({
            role: z.string(),
            content: z.string(),
            createdAt: timestamp.optional(),
            constraint: ChatConstraintActionSchema.optional(),
            selection: AccountSelectionSchema.optional(),
          })
          .catchall(JsonValueSchema),
      )
      .default([]),
  })
  .catchall(JsonValueSchema);
export type Chat = z.infer<typeof ChatSchema>;
export const ChatsSchema = z.array(ChatSchema);
export const OrderSchema = z
  .object({
    ...fields,
    status: OrderRecordSchema.shape.status,
    state: OrderStateSchema.optional(),
    lookupGap: OrderRecordSchema.shape.lookupGap,
    fields: OrderFieldsSchema,
    lastEdit: OrderEditRecordSchema.optional(),
    replacementPlan: ReplacementPlanSchema.optional(),
    replacementDraftQuantity: z.number().int().positive().max(1000000).nullish(),
    amendment: OrderRecordSchema.shape.amendment,
    replacementOrigin: ReplacementOriginSchema.optional(),
    mode: z.string().optional(),
    expiresAt: timestamp.nullish(),
    preview: JsonObjectSchema.nullable().optional(),
    receipt: JsonObjectSchema.nullable().optional(),
    warnings: z.array(z.string()).optional(),
    lastError: z.string().nullable().optional(),
    missing: z.array(z.object({ field: z.string(), question: z.string() })).optional(),
  })
  .catchall(JsonValueSchema);
export type Order = z.infer<typeof OrderSchema>;
export const NotificationViewSchema = z
  .object({ ...fields, read: z.boolean(), createdAt: timestamp.optional() })
  .catchall(JsonValueSchema);
export const InboxSchema = z.strictObject({
  notifications: z.array(NotificationViewSchema),
  orders: z.array(OrderSchema),
  reconciliations: z.array(z.object({ id }).catchall(JsonValueSchema)),
});
export const AccountsSchema = z
  .object({
    checks: BrokerChecksSchema.optional(),
    sourceWarnings: z.array(z.string()).optional(),
    accounts: z
      .array(
        z
          .object({
            accountId: accountIdSchema,
            accessMode: z.literal('READ_ONLY').optional(),
            environment: z.enum(['PAPER', 'LIVE', 'UNKNOWN', 'LOCAL_SIM']).optional(),
            executionPolicy: AccountPolicySchema.optional(),
            currency: z
              .string()
              .regex(/^[A-Z]{3}$/)
              .nullish(),
          })
          .catchall(JsonValueSchema),
      )
      .max(1000)
      .refine((list) => new Set(list.map((a) => a.accountId)).size === list.length),
    snapshots: z.array(
      z
        .object({
          id,
          accountId: accountIdSchema.optional(),
          asOf: timestamp.nullish(),
          receivedAt: timestamp.nullish(),
        })
        .catchall(JsonValueSchema),
    ),
    unavailable: z.object({ code: z.string(), message: z.string() }).nullable(),
  })
  .refine(
    (value) =>
      checksMatch(value.checks, value.accounts.length) &&
      (!value.checks ||
        (value.unavailable
          ? value.checks.every((row) => row.outcome === 'UNAVAILABLE')
          : value.checks.some((row) => row.outcome !== 'UNAVAILABLE'))),
  );
export const DisplaySettingsSchema = z.object(SettingsSchema.shape).catchall(JsonValueSchema);
export const BootstrapSchema = z.strictObject({
  capabilities: JsonObjectSchema,
  settings: DisplaySettingsSchema,
  runtime: JsonObjectSchema,
  toolInventory: JsonValueSchema.optional(),
  taskNames: z.array(z.string()).optional(),
});

/** User-visible records may retain older display metadata. Named amounts, identities,
 * timestamps and logical state must match before metadata may be shown. */
export const SessionViewSchema = z.strictObject({
  csrfToken: z.string().min(1).max(512),
  expiresAt: timestamp,
});
export const LogoutViewSchema = z.strictObject({ loggedOut: z.literal(true) });
export const CancelChatViewSchema = z.strictObject({
  id,
  status: z.literal('CANCELLING'),
  orderCancellation: z.literal(false),
});
export const LocalConfirmationViewSchema = z.strictObject({
  id,
  status: z.enum(['CANCELLED', 'OPEN', 'PARTIALLY_FILLED', 'FILLED', 'EXPIRED']),
  synthetic: z.literal(true),
  repeated: z.boolean().optional(),
  message: z.string().optional(),
});
export const FileViewSchema = z
  .object({
    ...fields,
    name: z.string().min(1),
    mimeType: z.string().min(1),
    bytes: count,
    checksum: z.string().min(1),
    createdAt: timestamp,
    content: z.string().optional(),
    dataBase64: z.string().optional(),
  })
  .catchall(JsonValueSchema);
export const FileInspectionViewSchema = z.strictObject({
  fileId: id,
  checksum: z.string().min(1),
  rows: z.array(dataRow),
  uniqueEvents: count,
  duplicates: count,
  totals: z.record(z.string(), z.string()),
  ledgerUpdated: z.literal(false),
});
export const PortfolioViewSchema = z
  .object({
    ...fields,
    name: z.string().min(1),
    weights: z.record(z.string(), z.number().nonnegative()),
    type: z.literal('RESEARCH_ONLY'),
    note: z.string(),
  })
  .catchall(JsonValueSchema);
export const BacktestSummaryViewSchema = z
  .object({
    ...BacktestArchiveRecordSchema.pick({
      id: true,
      createdAt: true,
      immutable: true,
      strategyVersionId: true,
      dataAuthority: true,
      manifest: true,
      requiredScopes: true,
    }).shape,
  })
  .catchall(JsonValueSchema);
export const BacktestViewSchema = BacktestSummaryViewSchema.extend({
  input: dataRow,
  result: dataRow,
  sources: BacktestArchiveRecordSchema.shape.sources,
});
export const StrategyViewSchema = StrategyVersionSchema.extend({
  versionId: id,
  archivedAt: timestamp.nullish(),
});
export const StrategySnapshotViewSchema = z
  .object({
    id,
    name: z.string(),
    asOf: timestamp,
    immutable: z.literal(true),
    authority: z.literal('USER_SUPPLIED_RULE_DATA'),
    liveMarketData: z.literal(false),
  })
  .catchall(JsonValueSchema);
const schedule = {
  ...fields,
  enabled: z.boolean(),
  nextRunAt: count,
  intervalMs: z.number().int().positive(),
};
export const AlertViewSchema = z
  .object({ ...schedule, previousMatched: z.boolean(), lastCheckedAt: timestamp.nullable() })
  .catchall(JsonValueSchema);
export const AlertEvaluationViewSchema = z.union([
  z.strictObject({ id, skipped: z.literal('PAUSED') }),
  z
    .object({
      alert: AlertViewSchema,
      matched: z.boolean(),
      notification: dataRow.nullable(),
      diagnostics: dataRow,
    })
    .catchall(JsonValueSchema),
]);
export const WatchViewSchema = z
  .object({ ...schedule, failures: count, lastCheckedAt: timestamp.nullable() })
  .catchall(JsonValueSchema);
export const JobViewSchema = z
  .object({
    ...schedule,
    failures: count,
    kind: z.enum(['CONDITION', 'HOLDINGS_BRIEF']),
    orderSubmitted: z.literal(false),
    lastRunAt: timestamp.nullish(),
  })
  .catchall(JsonValueSchema);
export const JobRunViewSchema = z.union([
  JobViewSchema,
  z.strictObject({ id, discarded: z.literal(true) }),
  z.strictObject({ id, skipped: z.literal(true) }),
]);
export const MonitoringViewSchema = z.strictObject({
  alerts: z.array(AlertViewSchema),
  jobs: z.array(JobViewSchema),
  watches: z.array(WatchViewSchema),
});
export const ProfileViewSchema = z
  .object({ revision: count, displayName: z.string(), bio: z.string() })
  .catchall(JsonValueSchema);
export const NativeSessionViewSchema = z
  .object({
    sessionId: z.string().min(1),
    entryCount: count,
    entries: z.array(z.object({ id: z.string(), type: z.string() }).catchall(JsonValueSchema)),
  })
  .catchall(JsonValueSchema)
  .nullable();
export const SharePreviewViewSchema = z
  .object({
    sourceType: z.enum(['chat', 'file']),
    sourceId: id,
    sourceRevision: revision,
    expiresInHours: z.number().int().positive(),
    title: z.string(),
    content: z.string(),
    previewHash: z.string().min(1),
    redaction: z.string(),
    removed: z.strictObject({ accountIdentifiers: count, credentialLines: count }),
  })
  .catchall(JsonValueSchema);
export const ShareLinkViewSchema = z
  .object({
    ...fields,
    urlPath: z.string().regex(/^\/share\/[A-Za-z0-9_-]{43}$/),
    expiresAt: timestamp,
  })
  .catchall(JsonValueSchema);
export const ShareViewSchema = z
  .object({
    ...fields,
    sourceType: z.enum(['chat', 'file']),
    sourceId: id,
    title: z.string(),
    revoked: z.boolean(),
    expiresAt: timestamp,
    mode: z.literal('LOCAL_LINK_SNAPSHOT'),
  })
  .catchall(JsonValueSchema);
export const SearchHitViewSchema = z
  .object({
    kind: z.enum(['CHAT', 'STRATEGY', 'NOTIFICATION']),
    id,
    title: z.string(),
    excerpt: z.string(),
    updatedAt: timestamp.nullable(),
  })
  .catchall(JsonValueSchema);
export const SearchViewSchema = z
  .object({
    items: z.array(SearchHitViewSchema),
    total: count,
    limit: z.number().int().positive(),
    offset: count,
    hasMore: z.boolean(),
    complete: z.boolean(),
  })
  .catchall(JsonValueSchema)
  .refine(consistentPage);
export const ChatSearchViewSchema = z
  .object({
    items: ChatsSchema,
    total: count.optional(),
    limit: z.number().int().positive().optional(),
    offset: count.optional(),
  })
  .catchall(JsonValueSchema);
