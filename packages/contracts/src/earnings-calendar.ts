import { z } from 'zod';
import {
  EarningsCursor,
  earningsOffset,
  EarningsScheduleFields,
  EarningsTimingSchema,
  EarningsWindowSchema,
  EarningsDeclarationSchema,
  EarningsOriginSchema,
} from './earnings-source.ts';
import { DailyScheduleSchema } from './daily-schedule.ts';
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
    'A real calendar date is required.',
  );
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const amount = z.union([
  z.number().finite().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  z.string().regex(/^-?\d{1,16}(?:\.\d{1,28})?$/),
]);
export const EarningsCalendarQuerySchema = z
  .strictObject({
    from: day,
    to: day,
    symbols: z
      .array(symbol)
      .max(8)
      .refine((v) => new Set(v).size === v.length)
      .default([]),
    after: EarningsCursor.optional(),
    timeZone: DailyScheduleSchema.shape.timeZone.default('UTC'),
    page: z.number().int().min(0).max(1000).default(0),
    limit: z.number().int().min(1).max(100).default(100),
  })
  .refine(
    (value) =>
      value.from <= value.to && Date.parse(value.to) - Date.parse(value.from) <= 90 * 86400000,
    'Calendar range must be ordered and no longer than 90 days.',
  );
export type EarningsCalendarQuery = z.infer<typeof EarningsCalendarQuerySchema>;
export const EarningsSourceRowSchema = z
  .object({
    symbol,
    date: day,
    ...EarningsScheduleFields,
    time: z.string().max(200).nullable().optional(),
    lastUpdated: z
      .union([day, z.iso.datetime({ offset: true })])
      .nullable()
      .optional(),
    epsActual: amount.nullable().optional(),
    epsEstimated: amount.nullable().optional(),
    revenueActual: amount.nullable().optional(),
    revenueEstimated: amount.nullable().optional(),
  })
  .catchall(z.json());
export const EarningsSourceRowsSchema = z.array(EarningsSourceRowSchema).max(4000);
export const EarningsSnapshotSchema = EarningsOriginSchema.extend({
  version: z.literal(1),
  rows: z.array(EarningsSourceRowSchema.strict()).max(100),
}).refine(
  (v) =>
    v.coverage.recordCount === v.rows.length &&
    v.rows.every(
      (r) =>
        r.date >= v.coverage.from &&
        r.date <= v.coverage.to &&
        v.coverage.symbols.includes(r.symbol),
    ),
);
export type EarningsSourceRow = z.infer<typeof EarningsSourceRowSchema>;
export const EarningsCalendarReportSchema = z
  .strictObject({
    version: z.literal(1),
    requested: EarningsCalendarQuerySchema,
    status: z.enum([
      'ROWS',
      'NO_MATCH_IN_RETURNED',
      'EMPTY_SOURCE_RESPONSE',
      'UNAVAILABLE',
      'NO_EVENTS_IN_DECLARED_RANGE',
    ]),
    source: z.string().nullable(),
    receivedAt: z.iso.datetime({ offset: true }).nullable(),
    sourceAsOf: z.iso.datetime({ offset: true }).nullable(),
    sourceRows: z.number().int().nonnegative().max(4000),
    matchedRows: z.number().int().nonnegative().max(4000),
    truncated: z.boolean(),
    coverage: z.enum(['SOURCE_PAGE_ONLY_UNVERIFIED_TOTAL', 'FILE_DECLARED_RANGE']),
    window: EarningsWindowSchema.optional(),
    declaration: EarningsDeclarationSchema.optional(),
    dateBasis: z.literal('SOURCE_DATE_TIMEZONE_UNVERIFIED'),
    issues: z.array(z.string()),
    items: z
      .array(
        z.strictObject({
          sourceIndex: z.number().int().nonnegative(),
          symbol,
          date: day,
          time: z.string().max(200).nullable(),
          timing: EarningsTimingSchema.optional(),
          lastUpdated: z.union([day, z.iso.datetime({ offset: true })]).nullable(),
          sameDateRows: z.number().int().positive(),
          epsActual: z
            .string()
            .regex(/^-?\d{1,16}(?:\.\d{1,28})?$/)
            .nullable(),
          epsEstimated: z
            .string()
            .regex(/^-?\d{1,16}(?:\.\d{1,28})?$/)
            .nullable(),
          revenueActual: z
            .string()
            .regex(/^-?\d{1,16}(?:\.\d{1,28})?$/)
            .nullable(),
          revenueEstimated: z
            .string()
            .regex(/^-?\d{1,16}(?:\.\d{1,28})?$/)
            .nullable(),
        }),
      )
      .max(4000),
  })
  .refine((value) => {
    if (value.matchedRows !== value.items.length || value.matchedRows > value.sourceRows)
      return false;
    if (new Set(value.items.map((row) => row.sourceIndex)).size !== value.items.length)
      return false;
    if (
      value.items.some(
        (row) =>
          row.sourceIndex >= value.sourceRows ||
          row.date < value.requested.from ||
          row.date > value.requested.to ||
          (value.requested.symbols.length > 0 && !value.requested.symbols.includes(row.symbol)),
      )
    )
      return false;
    if (value.window) {
      const w = value.window;
      if (w.offset !== earningsOffset(value.requested.after) || w.offset + value.sourceRows > 4000)
        return false;
      if (
        w.next &&
        (value.source !== 'fmp' ||
          value.declaration ||
          !value.truncated ||
          !value.sourceRows ||
          earningsOffset(w.next) !== w.offset + value.sourceRows ||
          (value.requested.after && value.requested.after.split('.')[2] !== w.next.split('.')[2]))
      )
        return false;
    } else if (value.requested.after && value.status !== 'UNAVAILABLE') return false;
    if ((value.coverage === 'FILE_DECLARED_RANGE') !== !!value.declaration) return false;
    if (value.declaration) {
      const d = value.declaration;
      const q = value.requested;
      const coverage = d.coverage;
      if (
        value.status === 'UNAVAILABLE' ||
        value.window ||
        value.truncated ||
        q.page !== 0 ||
        q.after ||
        value.source !== d.source ||
        value.sourceAsOf !== d.asOf ||
        !value.receivedAt ||
        Date.parse(value.receivedAt) < Date.parse(d.asOf) ||
        q.from < coverage.from ||
        q.to > coverage.to ||
        !q.symbols.length ||
        q.symbols.some((s) => !coverage.symbols.includes(s)) ||
        value.sourceRows !== d.index.length ||
        value.sourceRows > q.limit
      )
        return false;
      const matched = d.index.filter(
        (r) => q.symbols.includes(r.symbol) && r.date >= q.from && r.date <= q.to,
      );
      if (
        matched.length !== value.matchedRows ||
        value.items.some(
          (r) =>
            d.index[r.sourceIndex]?.symbol !== r.symbol || d.index[r.sourceIndex]?.date !== r.date,
        )
      )
        return false;
      if (value.status !== (matched.length ? 'ROWS' : 'NO_EVENTS_IN_DECLARED_RANGE')) return false;
    } else if (value.status === 'NO_EVENTS_IN_DECLARED_RANGE') return false;
    const counts = new Map<string, number>();
    for (const row of value.items) {
      const key = JSON.stringify([row.symbol, row.date]);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (
      value.items.some(
        (row) => row.sameDateRows !== counts.get(JSON.stringify([row.symbol, row.date])),
      )
    )
      return false;
    if (value.status === 'NO_EVENTS_IN_DECLARED_RANGE')
      return !!value.declaration && value.matchedRows === 0;
    if (value.status === 'UNAVAILABLE' || value.status === 'EMPTY_SOURCE_RESPONSE')
      return value.sourceRows === 0;
    return value.status === 'ROWS'
      ? value.items.length > 0
      : value.sourceRows > 0 && value.items.length === 0;
  }, 'Calendar status, range and source row references must agree.');
export type EarningsCalendarReport = z.infer<typeof EarningsCalendarReportSchema>;
