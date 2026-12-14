import {
  FINANCIAL_COMPARISON_METRICS,
  FinancialComparisonSourcesSchema,
  FinancialSourceEnvelopeSchema,
  FinancialRowIdentitySchema,
  FinancialValueSchema,
  FinancialSourceLinkSchema,
  FinancialComparisonReportSchema,
} from '../../contracts/src/financial-comparison.ts';
import type {
  FinancialComparisonReport,
  FinancialEvidence,
  FinancialComparisonIssue,
} from '../../contracts/src/financial-comparison.ts';
import { compareFinancialPeriods } from '../../domain/src/financial-comparison.ts';
import type { FinancialComparisonRow } from '../../domain/src/financial-comparison.ts';

function originalText(value: unknown, max: number): string | null {
  return (typeof value === 'string' || typeof value === 'number') && String(value).length <= max
    ? String(value)
    : null;
}
/** Expand only already-parsed finite numbers; supplied strings must already use decimal notation. */
export function decimalText(value: string | number): string {
  if (typeof value === 'string') return value;
  const encoded = String(value);
  if (!/[eE]/.test(encoded)) return encoded;
  const [coefficient = '', exponent = '0'] = encoded.toLowerCase().split('e');
  const sign = coefficient.startsWith('-') ? '-' : '';
  const [whole = '', fraction = ''] = coefficient.replace(/^-/, '').split('.');
  const digits = whole + fraction;
  const point = whole.length + Number(exponent);
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits + '0'.repeat(point - digits.length);
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

export function readFinancialRows(
  securities: ReturnType<typeof FinancialComparisonSourcesSchema.parse>,
): { rows: FinancialComparisonRow<FinancialEvidence>[]; issues: FinancialComparisonIssue[] } {
  const rows: FinancialComparisonRow<FinancialEvidence>[] = [];
  const issues: FinancialComparisonIssue[] = [];
  for (const security of securities) {
    for (const kind of ['income', 'balance', 'cashflow', 'ratios'] as const) {
      if (!Object.hasOwn(security.statements, kind)) continue;
      const source = security.statements[kind];
      const parsed = FinancialSourceEnvelopeSchema.safeParse(source);
      if (!parsed.success) {
        issues.push({
          symbol: security.symbol,
          kind,
          rowIndex: null,
          code: source == null ? 'SOURCE_UNAVAILABLE' : 'INVALID_SOURCE',
        });
        continue;
      }
      const envelope = parsed.data;
      envelope.data.forEach((row, rowIndex) => {
        const identity = FinancialRowIdentitySchema.safeParse(row);
        if (!identity.success || identity.data.symbol !== security.symbol) {
          issues.push({
            symbol: security.symbol,
            kind,
            rowIndex,
            code: identity.success ? 'SYMBOL_MISMATCH' : 'INVALID_IDENTITY',
          });
          return;
        }
        const values: FinancialComparisonRow<FinancialEvidence>['values'] = {};
        let invalidValue = false;
        for (const metric of FINANCIAL_COMPARISON_METRICS.filter((item) => item.kind === kind)) {
          const value = row[metric.id];
          const parsedValue = FinancialValueSchema.safeParse(value);
          const encoded = parsedValue.success ? decimalText(parsedValue.data) : null;
          const valid = encoded !== null && FinancialValueSchema.safeParse(encoded).success;
          const status = value == null ? 'MISSING' : valid ? 'AVAILABLE' : 'INVALID';
          values[metric.id] = { status, value: valid ? encoded : null };
          invalidValue ||= status === 'INVALID';
        }
        if (invalidValue)
          issues.push({ symbol: security.symbol, kind, rowIndex, code: 'INVALID_VALUE' });
        const linkValue = row.finalLink ?? row.link;
        const link = FinancialSourceLinkSchema.safeParse(linkValue);
        if (linkValue != null && !link.success)
          issues.push({ symbol: security.symbol, kind, rowIndex, code: 'UNSAFE_SOURCE_LINK' });
        rows.push({
          symbol: security.symbol,
          kind,
          date: identity.data.date,
          period: identity.data.period,
          currency: identity.data.reportedCurrency,
          values,
          evidence: {
            kind,
            rowIndex,
            source: envelope.source,
            sourceAsOf: envelope.asOf,
            receivedAt: envelope.receivedAt,
            mode: envelope.mode,
            complete: envelope.complete,
            fiscalYearRaw: originalText(row.fiscalYear ?? row.calendarYear, 100),
            filedAtRaw: originalText(row.filingDate ?? row.fillingDate, 300),
            acceptedAtRaw: originalText(row.acceptedDate, 300),
            sourceUrl: link.success ? link.data : null,
          },
        });
      });
    }
  }
  return { rows, issues };
}
export function compareFinancialSources(input: unknown): FinancialComparisonReport {
  const securities = FinancialComparisonSourcesSchema.parse(input);
  const { rows, issues } = readFinancialRows(securities);
  const symbols = securities.map((item) => item.symbol);
  const groups = compareFinancialPeriods(symbols, rows, FINANCIAL_COMPARISON_METRICS);
  return FinancialComparisonReportSchema.parse({
    method: 'SOURCE_REPORTED_PERIOD_COMPARISON',
    symbols,
    groups,
    issues,
    warnings: [
      ...(groups.length > 1 ? ['PERIOD_OR_CURRENCY_DIFFERS'] : []),
      'REPORT_DEFINITION_UNVERIFIED',
      'VALUATION_PRICE_TIME_UNKNOWN',
      'SOURCE_NOT_INDEPENDENTLY_VERIFIED',
    ],
  });
}
