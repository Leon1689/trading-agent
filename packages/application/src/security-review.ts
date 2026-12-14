import { analyzeObservedPrices } from '../../domain/src/security-review.ts';
import { compareFinancialPeriods } from '../../domain/src/financial-comparison.ts';
import {
  SecurityReviewSourceSchema,
  SecurityReviewSchema,
  SecurityDateSchema,
  SecurityTimeSchema,
  securitySourceKinds,
  type SecurityReview,
  type SecuritySource,
  type SecurityIssue,
} from '../../contracts/src/security-review.ts';
import {
  FinancialSourceLinkSchema,
  FINANCIAL_COMPARISON_METRICS,
  FinancialValueSchema,
} from '../../contracts/src/financial-comparison.ts';
import { readFinancialRows, decimalText } from './financial-comparison.ts';

type Row = Record<string, unknown>;
type Query = Pick<SecurityReview, 'symbol' | 'from' | 'to' | 'frequency' | 'limit'> & {
  now: number;
};
type Section = SecuritySource['kind'];
type Payload = ReturnType<typeof SecurityReviewSourceSchema.parse>;
function object(v: unknown): v is Row {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function label(value: unknown, max = 300): string | null {
  return typeof value === 'string' && value.trim().length && value.length <= max
    ? value.trim()
    : null;
}
function amount(v: unknown): string | null {
  const n = FinancialValueSchema.safeParse(v);
  if (!n.success) return null;
  const text = decimalText(n.data);
  return Number(text) > 0 && FinancialValueSchema.safeParse(text).success ? text : null;
}
function issue(source: SecuritySource, problem: SecurityIssue): void {
  if (!source.issues.includes(problem)) source.issues.push(problem);
}
function envelope(
  kind: Section,
  value: unknown,
  now: number,
): { evidence: SecuritySource; data: Payload | null } {
  const evidence: SecuritySource = {
    kind,
    provider: null,
    asOf: null,
    receivedAt: null,
    mode: null,
    complete: null,
    count: 0,
    issues: [],
  };
  const data = SecurityReviewSourceSchema.safeParse(value);
  if (!data.success) {
    issue(evidence, value == null ? 'NO_SOURCE' : 'INVALID');
    return { evidence, data: null };
  }
  const record = data.data;
  Object.assign(evidence, {
    provider: record.source,
    asOf: record.asOf,
    receivedAt: record.receivedAt,
    mode: record.mode,
    complete: record.complete,
    count: record.data.length,
  });
  if (record.asOf === null || record.receivedAt === null) issue(evidence, 'NO_TIME');
  if (!record.data.length) issue(evidence, 'EMPTY');
  if (record.complete !== true || record.missing?.length) issue(evidence, 'INCOMPLETE');
  if ([record.asOf, record.receivedAt].some((t) => t && Date.parse(t) > now)) {
    issue(evidence, 'FUTURE');
    return { evidence, data: null };
  }
  return { evidence, data: record };
}
function point(row: Row | undefined): number | null {
  const n = amount(row?.adjustedClose);
  return n && Number(n) >= 1e-10 && Number(n) <= Number.MAX_SAFE_INTEGER ? Number(n) : null;
}
function prices(query: Query, data: Payload, source: SecuritySource): SecurityReview['prices'] {
  if (data.priceBasis !== 'split_and_dividend_adjusted_eod') {
    issue(source, 'UNKNOWN_BASIS');
    return null;
  }
  const days = new Set<string>();
  const rows: { date: string; close: number }[] = [];
  for (const row of data.data) {
    const date = SecurityDateSchema.safeParse(row.date);
    const close = point(row);
    if (row.symbol !== query.symbol) {
      issue(source, 'WRONG_SYMBOL');
      continue;
    }
    if (!date.success || close === null) {
      issue(source, 'INVALID');
      continue;
    }
    if (date.data < query.from || date.data > query.to) {
      issue(source, 'OUT_OF_RANGE');
      continue;
    }
    if (
      Date.parse(date.data) >
      Math.min(
        query.now,
        ...[source.asOf, source.receivedAt]
          .filter((t): t is string => !!t)
          .map((t) => Date.parse(t)),
      )
    ) {
      issue(source, 'FUTURE');
      continue;
    }
    if (days.has(date.data)) {
      issue(source, 'DUPLICATE');
      continue;
    }
    days.add(date.data);
    rows.push({ date: date.data, close });
  }
  if (rows.length !== data.data.length) return null;
  return analyzeObservedPrices(
    query.symbol,
    rows.sort((a, b) => a.date.localeCompare(b.date)),
  );
}
function news(data: Payload, source: SecuritySource, query: Query): SecurityReview['news'] {
  const result: SecurityReview['news'] = [];
  for (const [rowIndex, row] of data.data.entries()) {
    if (row.symbol !== query.symbol) {
      issue(source, 'WRONG_SYMBOL');
      continue;
    }
    const title = label(row.title, 1500);
    if (!title) {
      issue(source, 'INVALID');
      continue;
    }
    const url = FinancialSourceLinkSchema.safeParse(row.url);
    if (!url.success && row.url != null) issue(source, 'UNSAFE_LINK');
    const instant = (x: unknown): string | null => {
      const time = SecurityTimeSchema.safeParse(x);
      if (time.success) return time.data;
      if (x != null) issue(source, 'INVALID');
      return null;
    };
    const publishedAt = instant(row.publishedAt);
    const revisedAt = instant(row.revisedAt);
    if (!publishedAt) issue(source, 'NO_TIME');
    if ([publishedAt, revisedAt].some((t) => t && Date.parse(t) > query.now)) {
      issue(source, 'FUTURE');
      continue;
    }
    if (publishedAt && revisedAt && Date.parse(revisedAt) < Date.parse(publishedAt)) {
      issue(source, 'INVALID');
      continue;
    }
    result.push({
      rowIndex,
      title,
      publisher: label(row.publisher ?? row.source),
      url: url.success ? url.data : null,
      publishedAt,
      revisedAt,
      happenedAt: instant(row.happenedAt),
    });
  }
  if (result.length > 5) issue(source, 'INCOMPLETE');
  return result.slice(0, 5);
}
/** Make a self-contained read model. Do not substitute a quote, filing or event across securities. */
export function reviewSecurity(query: Query, security: Row): SecurityReview {
  const { symbol, from, to, frequency, limit, now } = query;
  const sources: SecuritySource[] = [];
  const statements: Row = {};
  let quote: SecurityReview['quote'] = null;
  let profile: SecurityReview['profile'] = null;
  let history: SecurityReview['prices'] = null;
  let events: SecurityReview['news'] = [];
  for (const kind of securitySourceKinds) {
    const raw = Object.hasOwn(security, kind)
      ? security[kind]
      : object(security.statements)
        ? security.statements[kind]
        : null;
    const { evidence, data } = envelope(kind, raw, now);
    sources.push(evidence);
    if (security.symbol !== symbol) {
      if (security.symbol != null) issue(evidence, 'WRONG_SYMBOL');
      continue;
    }
    if (!data || !data.data.length) continue;
    if (kind === 'history') {
      history = prices(query, data, evidence);
      continue;
    }
    if (kind === 'news') {
      events = news(data, evidence, query);
      continue;
    }
    if (kind === 'profile' || kind === 'quote') {
      const row = data.data[0];
      if (data.data.length !== 1 || !row) {
        issue(evidence, 'DUPLICATE');
        continue;
      }
      if (row.symbol !== symbol) {
        issue(evidence, 'WRONG_SYMBOL');
        continue;
      }
      if (kind === 'profile') {
        profile = {
          name: label(row.companyName ?? row.name),
          industry: label(row.industry),
          sector: label(row.sector),
          country: label(row.country),
        };
        if (Object.values(profile).every((v) => v === null)) issue(evidence, 'INCOMPLETE');
        continue;
      }
      const price = amount(row.price);
      const currency =
        typeof row.currency === 'string' && /^[A-Z]{3}$/.test(row.currency) ? row.currency : null;
      const quotedAt = SecurityTimeSchema.safeParse(row.asOf);
      if (!price || (row.asOf != null && !quotedAt.success)) {
        issue(evidence, 'INVALID');
        continue;
      }
      if (quotedAt.success && Date.parse(quotedAt.data) > now) {
        issue(evidence, 'FUTURE');
        continue;
      }
      if (quotedAt.success && data.asOf && Date.parse(quotedAt.data) !== Date.parse(data.asOf)) {
        issue(evidence, 'INVALID');
        continue;
      }
      if (!currency) issue(evidence, 'INCOMPLETE');
      quote = { price, currency, asOf: quotedAt.success ? quotedAt.data : data.asOf };
      continue;
    }
    if (data.data.length > limit) {
      issue(evidence, 'OUT_OF_RANGE');
      continue;
    }
    statements[kind] = data;
  }
  const { rows, issues } = readFinancialRows([{ symbol, statements }]);
  for (const source of sources) {
    for (const row of issues.filter((v) => v.kind === source.kind)) {
      issue(
        source,
        row.code === 'UNSAFE_SOURCE_LINK'
          ? 'UNSAFE_LINK'
          : row.code === 'SYMBOL_MISMATCH'
            ? 'WRONG_SYMBOL'
            : 'INVALID',
      );
    }
  }
  const eligible = rows.filter((row) => {
    const evidence = sources.find((s) => s.kind === row.kind);
    if (!evidence) return false;
    if ((row.period === 'FY') !== (frequency === 'annual')) {
      issue(evidence, 'INVALID_PERIOD');
      return false;
    }
    if (Date.parse(row.date) > now) {
      issue(evidence, 'FUTURE');
      return false;
    }
    return true;
  });
  const periods = compareFinancialPeriods([symbol], eligible, FINANCIAL_COMPARISON_METRICS).map(
    (g) => {
      const values = g.metrics.map((m) => {
        const cell = m.cells[0];
        const source = sources.find((s) => s.kind === m.kind);
        if (source && cell?.status === 'CONFLICT') issue(source, 'DUPLICATE');
        return { id: m.id, status: cell?.status ?? 'MISSING', value: cell?.value ?? null };
      });
      return {
        date: g.date,
        period: g.period,
        currency: g.currency,
        values,
        evidence: g.evidence[0]?.records ?? [],
      };
    },
  );
  return SecurityReviewSchema.parse({
    symbol,
    asOf: new Date(now).toISOString(),
    from,
    to,
    frequency,
    limit,
    profile,
    quote,
    prices: history,
    periods,
    news: events,
    sources,
    methodology: 'OBSERVED_ADJUSTED_CLOSE_V1',
    executionAllowed: false,
  });
}
