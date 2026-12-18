import { z } from 'zod';
import { AccountSelectionSchema } from './account-selection.ts';
import { StockCostReportSchema } from './stock-cost-report.ts';

export const PhoneTextSchema = z.string();
export const PhoneRevisionSchema = z.number().int().positive().safe();
export const PhoneToolEventSchema = z.object({
  name: z.string(),
  callId: z.string(),
  isError: z.boolean().optional(),
});
const code = z.string().regex(/^\d{8}$/);
const stamp = z.iso.datetime();
const version = z.number().int().nonnegative().safe();
const privateOrigin = z
  .string()
  .max(256)
  .regex(
    /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.ts\.net(?::[1-9]\d{0,4})?$/,
  )
  .refine((s) => {
    try {
      return new URL(s).origin === s;
    } catch {
      return false;
    }
  });
export const RemoteSettingsSchema = z.strictObject({
  origin: privateOrigin,
  login: z
    .string()
    .min(1)
    .max(254)
    .regex(/^[A-Za-z0-9._@+-]+$/),
  port: z
    .number()
    .int()
    .min(1024)
    .max(65535)
    .refine((n) => ![5000, 5001].includes(n)),
});
export type RemoteSettings = z.infer<typeof RemoteSettingsSchema>;
export const PhonePermissionsSchema = z
  .strictObject({ research: z.boolean(), costs: z.boolean() })
  .refine((v) => v.research || v.costs);
export const LinkPhoneSchema = z.strictObject({
  selection: AccountSelectionSchema,
  code,
  permissions: PhonePermissionsSchema,
  hours: z.union([z.literal(1), z.literal(4), z.literal(8)]),
  questions: z.number().int().min(1).max(100),
});
export const RevokePhoneSchema = z.strictObject({ revision: version });
export const PhoneAdminSchema = z
  .strictObject({
    enabled: z.boolean(),
    model: z.boolean(),
    ledger: z.boolean(),
    pending: z.boolean(),
    linked: z.boolean(),
    revision: version,
    expiresAt: stamp.nullable(),
    permissions: PhonePermissionsSchema.nullable(),
    remaining: version,
    origin: privateOrigin.nullable(),
  })
  .refine(
    (v) =>
      v.linked === (v.expiresAt !== null && v.permissions !== null) &&
      v.enabled === (v.origin !== null),
  );
export type PhoneAdmin = z.infer<typeof PhoneAdminSchema>;
export type LinkPhone = z.infer<typeof LinkPhoneSchema>;
export type PhonePermissions = z.infer<typeof PhonePermissionsSchema>;
export const PhoneStateSchema = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('UNPAIRED') }),
  z.strictObject({ state: z.literal('PENDING'), code, expiresAt: stamp }),
  z.strictObject({
    state: z.literal('LINKED'),
    linkId: z.uuid(),
    expiresAt: stamp,
    permissions: PhonePermissionsSchema,
    remaining: version,
    current: z.uuid().nullable(),
    scope: z.enum(['LOCAL_ONLY', 'ACCOUNT']),
    canApprove: z.literal(false),
    canTrade: z.literal(false),
  }),
]);
export const PhoneQuestionSchema = z.strictObject({
  requestId: z.uuid(),
  message: z.string().trim().min(1).max(8000),
  consent: z.literal('ASK_MY_RESEARCH_AGENT'),
  restartAfter: z.uuid().optional(),
});
export const PhoneLookupSchema = z.strictObject({ requestId: z.uuid() });
const trace = z.strictObject({
  task: z.string().regex(/^[a-z_]{2,60}$/),
  state: z.enum(['STARTED', 'DONE', 'FAILED']),
});
const source = z.strictObject({
  label: z.string().min(1).max(200),
  source: z.string().max(180).nullable(),
  asOf: z.string().max(48).nullable(),
});
export const PhoneTurnSchema = z.strictObject({
  requestId: z.uuid(),
  state: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  question: z.string().max(8000),
  text: z.string().max(64000),
  truncated: z.boolean(),
  symbols: z.array(z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/)).max(12),
  tools: z.array(trace).max(32),
  sources: z.array(source).max(30),
  warnings: z.array(z.string().max(360)).max(12),
});
export const PhoneCostsSchema = z.strictObject({
  revision: StockCostReportSchema.shape.revision,
  scope: StockCostReportSchema.shape.scope,
  rows: StockCostReportSchema.shape.rows.max(250),
  truncated: z.boolean(),
  checkedAt: stamp,
});
export const PhoneCostRequestSchema = z.strictObject({
  symbol: z
    .string()
    .regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/)
    .optional(),
});
export type PhoneState = z.infer<typeof PhoneStateSchema>;
export type PhoneQuestion = z.infer<typeof PhoneQuestionSchema>;
export type PhoneTurn = z.infer<typeof PhoneTurnSchema>;
export type PhoneCosts = z.infer<typeof PhoneCostsSchema>;
export type PhoneCostRequest = z.infer<typeof PhoneCostRequestSchema>;
export const PhoneEmptySchema = z.strictObject({});

// Shared by the desktop projection and the phone. Filtering does not start a
// different ledger, so a view cannot go backwards within the same grant.
export function acceptsPhoneReport(
  report: Pick<PhoneCosts, 'scope' | 'rows' | 'revision'>,
  scope: 'ACCOUNT' | 'LOCAL_ONLY',
  previous: number | null,
): boolean {
  if (report.scope === 'NOT_SELECTED')
    return (
      scope === 'LOCAL_ONLY' &&
      report.rows.length === 0 &&
      report.revision === null &&
      previous === null
    );
  return (
    report.scope === scope &&
    report.revision !== null &&
    Number.isSafeInteger(report.revision) &&
    (previous === null || report.revision >= previous) &&
    !report.rows.some((row) => row.cost && row.cost.basis !== 'PERSONAL_LEDGER') &&
    new Set(report.rows.map((row) => row.symbol)).size === report.rows.length
  );
}
