import { OptionReportingSchema, consistentReportedEquity } from './option-reporting.ts';
import { z } from 'zod';
import { SupplierDecimalSchema, SupplierOptionMetricsSchema } from './option-metrics.ts';

export const OptionCandidateRulesSchema = z.strictObject({
  maxPages: z.number().int().min(1).max(5),
  maxResults: z.number().int().min(1).max(100),
  maxQuoteAgeSeconds: z.number().int().min(1).max(86400),
  maxRelativeSpread: z.string().regex(/^(?:0|1)(?:\.\d{1,6})?$|^2(?:\.0{1,6})?$/),
  minOpenInterest: z.string().regex(/^(?:0|[1-9]\d{0,23})$/),
  openInterestOnOrAfter: z.iso.date(),
  requireReportedEquity: z.boolean().optional(),
});
// Saved screenings used to contain only these liquidity fields. A damaged full
// report must not silently fall back to that projection and lose its provenance.
const legacyLiquidityMetrics = z.strictObject({
  source: z.literal('alpaca'),
  feed: z.enum(['opra', 'indicative']),
  receivedAt: z.iso.datetime({ offset: true }),
  quoteAsOf: z.iso.datetime({ offset: true }).nullable(),
  openInterest: SupplierOptionMetricsSchema.shape.openInterest,
  reporting: OptionReportingSchema.optional(),
});
export const OptionCandidateRowSchema = z.object({
  contract: z.string().min(1).max(80),
  underlying: z.string().min(1).max(24),
  expiration: z.iso.date(),
  right: z.enum(['CALL', 'PUT']),
  strike: SupplierDecimalSchema,
  bid: SupplierDecimalSchema.nullable(),
  ask: SupplierDecimalSchema.nullable(),
  asOf: z.iso.datetime({ offset: true }).nullable(),
  supplierMetrics: z.union([SupplierOptionMetricsSchema, legacyLiquidityMetrics]),
});
export const OptionCandidateRankedSchema = OptionCandidateRowSchema.extend({
  sourcePage: z.number().int().min(1).max(5).optional(),
  relativeSpread: z.number().finite().nonnegative().max(2),
  quoteAgeSeconds: z.number().finite().nonnegative(),
});
export const OptionCandidateExclusionSchema = z.strictObject({
  contract: z.string().min(1).max(100),
  disposition: z.enum(['REVIEW', 'REJECTED']),
  reasons: z.array(z.string().min(1).max(80)).min(1),
});
const termCoverage = z
  .strictObject({
    page: z.number().int().min(1).max(5),
    rows: z.number().int().min(0).max(1000),
    matched: z.number().int().min(0).max(1000),
    pages: z.number().int().min(0).max(100),
    status: z.enum([
      'COMPLETE',
      'FAILED',
      'REPEATED_CURSOR',
      'PAGE_LIMIT',
      'UNCONFIGURED',
      'UNVERIFIED',
    ]),
  })
  .refine((m) => m.matched <= m.rows && (m.status === 'COMPLETE' ? m.pages > 0 : m.matched === 0));
export type OptionTermCoverage = z.infer<typeof termCoverage>;
export const OptionCandidateScreenSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    symbol: z.string().min(1).max(24),
    from: z.iso.date(),
    to: z.iso.date(),
    right: z.enum(['CALL', 'PUT']),
    evaluatedAt: z.iso.datetime(),
    source: z.string().nullable(),
    mode: z.string().nullable(),
    rules: OptionCandidateRulesSchema,
    pagesRead: z.number().int().min(1).max(5),
    rowsRead: z.number().int().nonnegative().max(5000),
    eligibleCount: z.number().int().nonnegative().max(5000),
    duplicatesCollapsed: z.number().int().nonnegative().max(5000),
    sourceExhausted: z.boolean(),
    contractCoverage: z.array(termCoverage).max(5).optional(),
    startedFromCursor: z.boolean(),
    stopReason: z.enum([
      'SOURCE_EXHAUSTED',
      'PAGE_LIMIT',
      'REPEATED_CURSOR',
      'PAGE_FAILED',
      'TIME_LIMIT',
      'INCOMPLETE_WITHOUT_CURSOR',
    ]),
    nextCursor: z.string().max(2000).nullable(),
    ranked: z.array(OptionCandidateRankedSchema).max(100),
    excluded: z.array(OptionCandidateExclusionSchema).max(5000),
    orderSubmitted: z.literal(false),
  })
  .refine(
    (v) =>
      !v.contractCoverage ||
      (v.contractCoverage.length === v.pagesRead &&
        v.contractCoverage.every((c, i) => c.page === i + 1) &&
        v.contractCoverage.reduce((sum, c) => sum + c.rows, 0) === v.rowsRead),
  )
  .refine((v) => {
    const ids = v.ranked.flatMap((row) => {
      const id = row.supplierMetrics.reporting?.terms?.id;
      return id ? [id.toLowerCase()] : [];
    });
    return (
      new Set(ids).size === ids.length &&
      new Set(v.ranked.map((row) => row.contract)).size === v.ranked.length &&
      v.ranked.length === Math.min(v.eligibleCount, v.rules.maxResults) &&
      v.contractCoverage?.every((page) => {
        const ranked = v.ranked.filter((row) => row.sourcePage === page.page);
        return (
          ranked.length <= page.rows &&
          (page.status === 'UNVERIFIED' ||
            (ranked.length <= page.matched &&
              ranked.every((row) => row.supplierMetrics.reporting?.pages === page.pages)))
        );
      }) !== false &&
      v.eligibleCount <= v.rowsRead &&
      v.pagesRead <= v.rules.maxPages
    );
  })
  .refine((v) =>
    v.ranked.every((row) => {
      const m = row.supplierMetrics;
      const r = m.reporting;
      if (
        ('schemaVersion' in m && row.sourcePage === undefined) ||
        (row.sourcePage !== undefined && row.sourcePage > v.pagesRead) ||
        row.underlying !== v.symbol ||
        row.right !== v.right ||
        row.expiration < v.from ||
        row.expiration > v.to ||
        !row.asOf ||
        !m.quoteAsOf ||
        Date.parse(row.asOf) !== Date.parse(m.quoteAsOf) ||
        (Date.parse(v.evaluatedAt) - Date.parse(m.quoteAsOf)) / 1000 !== row.quoteAgeSeconds ||
        row.quoteAgeSeconds > v.rules.maxQuoteAgeSeconds ||
        Date.parse(m.receivedAt) < Date.parse(m.quoteAsOf) ||
        Date.parse(m.receivedAt) > Date.parse(v.evaluatedAt) ||
        (v.mode !== 'synthetic' &&
          (v.source !== m.source || v.mode !== (m.feed === 'opra' ? 'live' : 'delayed')))
      )
        return false;
      if (v.rules.requireReportedEquity && !consistentReportedEquity(r)) return false;
      return (
        !r ||
        (r.contract === row.contract &&
          r.strike === row.strike &&
          r.underlying === row.underlying &&
          r.side === row.right &&
          r.expiry === row.expiration &&
          r.feedRequested === row.supplierMetrics.feed &&
          r.status === 'COMPLETE' &&
          r.matchPage !== null &&
          (!r.terms || r.terms.receivedAt === row.supplierMetrics.openInterest.receivedAt))
      );
    }),
  );
export type OptionCandidateRules = z.infer<typeof OptionCandidateRulesSchema>;
export type OptionCandidateRow = z.infer<typeof OptionCandidateRowSchema>;
export type OptionCandidateRanked = z.infer<typeof OptionCandidateRankedSchema>;
export type OptionCandidateExclusion = z.infer<typeof OptionCandidateExclusionSchema>;
export type OptionCandidateScreen = z.infer<typeof OptionCandidateScreenSchema>;
