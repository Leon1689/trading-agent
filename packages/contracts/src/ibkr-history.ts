import { OrderLookupGapSchema } from './orders.ts';
import { PaperOrderSchema, PaperOrderIdSchema } from './ibkr-paper.ts';
import { z } from 'zod';
import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { AccountSelectionSchema } from './account-selection.ts';

export const PaperHistoryRequestSchema = z.strictObject({
  revision: z.number().int().positive().safe(),
  selection: AccountSelectionSchema.extend({
    accountId: IbkrPaperAccountIdSchema,
    revision: z.number().int().positive().safe(),
  }),
  consent: z.literal('READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK'),
});

export const historyConfirmationFields = ['rc', 'includesRealTime', 'transactions'] as const;
const missingFields = z
  .array(z.enum(historyConfirmationFields))
  .min(1)
  .max(historyConfirmationFields.length)
  .refine((keys) => new Set(keys).size === keys.length);

const checked = {
  checkedAt: z.iso.datetime(),
  orderStatusVerified: z.literal(false),
  orderSubmitted: z.literal(false),
};
export const PaperHistoryResultSchema = z.discriminatedUnion('state', [
  z
    .strictObject({
      ...checked,
      state: z.literal('NOT_VERIFIED'),
      reason: z.enum(['SERVICE', 'HEADER', 'WINDOW', 'ITEMS', 'SCOPE', 'DIRECTION', 'SHAPE']),
      missing: missingFields.optional(),
      httpStatus: z.number().int().min(400).max(599).optional(),
      nextAt: z.iso.datetime().optional(),
    })
    .refine(
      (v) =>
        (!v.missing || v.reason === 'HEADER') &&
        (v.httpStatus === undefined || v.reason === 'SERVICE') &&
        (!v.nextAt || Date.parse(v.nextAt) > Date.parse(v.checkedAt)),
    ),
  z.strictObject({
    ...checked,
    state: z.literal('COOLDOWN'),
    nextAt: z.iso.datetime(),
  }),
  z
    .strictObject({
      ...checked,
      state: z.enum(['EMPTY', 'SAME_DIRECTION', 'OTHER_ACTIVITY']),
      from: z.iso.datetime(),
      to: z.iso.datetime(),
      includesRealTime: z.boolean(),
    })
    .refine((v) => Date.parse(v.from) < Date.parse(v.to)),
]);
export type PaperHistoryRequest = z.infer<typeof PaperHistoryRequestSchema>;
export type PaperHistoryResult = z.infer<typeof PaperHistoryResultSchema>;

// Reject missing or ambiguous evidence before projecting a result, even if the HTTP status is 200.
const stamp = z.number().int().safe().positive();
const noError = z.union([z.literal(false), z.literal('')]).nullish();
export const PaperHistoryHeaderSchema = z
  .object({
    id: z.literal('getTransactions'),
    rc: z.literal(0),
    currency: z.literal('USD'),
    error: noError,
    includesRealTime: z.boolean(),
  })
  .catchall(z.unknown());
// This weaker schema may diagnose omissions only. It never validates activity.
export const PaperHistoryOmissionsSchema = PaperHistoryHeaderSchema.partial({
  rc: true,
  includesRealTime: true,
});
export const PaperHistoryWindowSchema = z.object({ from: stamp, to: stamp });
export const PaperHistoryRowsSchema = z.object({
  transactions: z.array(z.record(z.string(), z.unknown())).max(10000),
});
export const PaperHistoryItemSchema = z.object({
  acctid: IbkrPaperAccountIdSchema,
  conid: z
    .union([z.number().int().positive().safe(), z.string().regex(/^[1-9]\d{0,14}$/)])
    .transform(String),
  date: z.string().trim().min(1).max(120),
  cur: z.literal('USD'),
  type: z.string().trim().min(1).max(48),
  error: noError,
});
export const PaperHistoryTargetSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  conid: z.number().int().positive().max(1e12),
  side: z.enum(['BUY', 'SELL']),
});
export type PaperHistoryTarget = z.infer<typeof PaperHistoryTargetSchema>;

export const MissingPaperOrderSchema = z.object({
  id: z.string().min(1).max(160),
  revision: z.number().int().positive().safe(),
  mode: z.literal('IBKR_PAPER'),
  synthetic: z.literal(false),
  lookupGap: OrderLookupGapSchema,
  brokerOrderId: PaperOrderIdSchema.pipe(z.string().regex(/^[1-9]\d{0,29}$/)),
  fields: PaperOrderSchema,
});

export type MissingPaperOrder = z.infer<typeof MissingPaperOrderSchema>;
export const PaperHistoryViewSchema = z.strictObject({
  id: z.string().min(1).max(160),
  revision: z.number().int().safe().positive(),
  selectionRevision: z.number().int().safe().positive(),
  observation: PaperHistoryResultSchema,
});

const calendarMonths = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const week = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const offsets = new Map([
  ['UTC', 0],
  ['GMT', 0],
  ['EST', -5],
  ['EDT', -4],
]);
const instant = z.iso.datetime({ offset: true });
// PortfolioAnalyst dates describe the reported activity day, not an execution timestamp.
export function historyDay(value: string): number | null {
  if (instant.safeParse(value).success) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  const m =
    /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat) ([A-Z][a-z]{2}) {1,2}(\d{1,2}) 00:00:00 (EST|EDT|UTC|GMT) (\d{4})$/.exec(
      value,
    );
  if (!m) return null;
  const y = Number(m[5]);
  const month = calendarMonths.indexOf(m[2] ?? '');
  const day = Number(m[3]);
  const offset = offsets.get(m[4] ?? '');
  if (offset === undefined || y < 1970 || month < 0) return null;
  const date = new Date(Date.UTC(y, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day || week[date.getUTCDay()] !== m[1])
    return null;
  return date.getTime() - offset * 3_600_000;
}
