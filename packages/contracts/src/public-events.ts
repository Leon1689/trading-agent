import { z } from 'zod';
import { SecAccessionSchema, filingUrl } from './filings.ts';

export const EventCategorySchema = z.enum(['MACRO', 'INDUSTRY', 'COMPANY']);
export const PolicyLookupSchema = z.strictObject({ category: z.enum(['MACRO', 'INDUSTRY']) });
export const DisclosureLookupSchema = z.strictObject({
  symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/),
  cik: z
    .string()
    .regex(/^\d{10}$/)
    .refine((s) => Number(s) > 0),
});
export type PolicyLookup = z.infer<typeof PolicyLookupSchema>;
export type DisclosureLookup = z.infer<typeof DisclosureLookupSchema>;
export const EventFilterSchema = z
  .strictObject({
    keyword: z.string().trim().min(1).max(120).optional(),
    dateField: z
      .enum([
        'PUBLICATION_OR_ACCEPTANCE',
        'PUBLICATION',
        'OCCURRENCE',
        'REVISION',
        'FILING',
        'ACCEPTANCE',
      ])
      .optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to);
export type EventFilter = z.infer<typeof EventFilterSchema>;
export const PublicEventQuerySchema = z
  .strictObject({
    categories: z.array(EventCategorySchema).min(1).max(3),
    company: DisclosureLookupSchema.optional(),
    filter: EventFilterSchema.optional(),
  })
  .refine(
    (v) =>
      new Set(v.categories).size === v.categories.length &&
      v.categories.includes('COMPANY') === !!v.company,
  );

export const policySources = {
  MACRO: { path: '/feeds/press_monetary.xml', prefix: 'monetary', label: 'Monetary Policy' },
  INDUSTRY: {
    path: '/feeds/press_bcreg.xml',
    prefix: 'bcreg',
    label: 'Banking and Consumer Regulatory Policy',
  },
} as const;
export function eventFeed(q: PolicyLookup | DisclosureLookup): string {
  return 'cik' in q
    ? 'https://data.sec.gov/submissions/CIK' + q.cik + '.json'
    : 'https://www.federalreserve.gov' + policySources[q.category].path;
}
export const EventIndexDetailsSchema = z.object({
  filings: z.object({
    recent: z.object({
      items: z.array(z.string()).max(5000).optional(),
      primaryDocDescription: z.array(z.string()).max(5000).optional(),
    }),
  }),
});
const text = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s));
const at = z.iso.datetime();
export const PolicyItemSchema = z
  .strictObject({
    title: text,
    link: z
      .string()
      .regex(
        /^https:\/\/www\.federalreserve\.gov\/newsevents\/pressreleases\/(?:bcreg|monetary)\d{8}[a-z]\.htm$/,
      ),
    category: z.string().max(80),
    publishedAt: at,
  })
  .refine((v) =>
    Object.values(policySources).some(
      (s) => v.category === s.label && v.link.includes('/' + s.prefix),
    ),
  );
const base = {
  title: text,
  sourceId: z.string().min(1).max(200),
  url: z.string().min(1).max(500),
};
const policy = z
  .strictObject({
    ...base,
    category: PolicyLookupSchema.shape.category,
    publishedAt: at,
  })
  .refine(
    (v) =>
      v.sourceId === v.url &&
      PolicyItemSchema.safeParse({
        title: v.title,
        link: v.url,
        category: policySources[v.category].label,
        publishedAt: v.publishedAt,
      }).success,
  );
const disclosure = z
  .strictObject({
    ...base,
    category: z.literal('COMPANY'),
    ...DisclosureLookupSchema.shape,
    issuer: text,
    sourceId: SecAccessionSchema,
    file: z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,180}\.html?$/i),
    form: z.enum(['8-K', '8-K/A']),
    items: z.array(z.string().regex(/^\d\.\d{2}$/)).max(100),
    occurredOn: z.iso.date().nullable(),
    filedOn: z.iso.date(),
    acceptedAt: at,
    revisedAt: at.nullable(),
  })
  .refine(
    (v) =>
      v.url === filingUrl(v.cik, v.sourceId, v.file) &&
      v.revisedAt === (v.form === '8-K/A' ? v.acceptedAt : null) &&
      (!v.occurredOn || v.occurredOn <= v.filedOn) &&
      new Set(v.items).size === v.items.length,
  );
export const PublicEventSchema = z.union([policy, disclosure]);
export type PublicEvent = z.infer<typeof PublicEventSchema>;
export type PublicEventQuery = z.infer<typeof PublicEventQuerySchema>;
export const EventPageSchema = z
  .strictObject({
    requested: z.union([PolicyLookupSchema, DisclosureLookupSchema]),
    feed: z.string().max(200),
    matched: z.number().int().min(0).max(5000),
    readDurationMs: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    excluded: z.number().int().min(0).max(500).optional(),
    skipped: z.number().int().min(0).max(5000),
    rows: z.array(PublicEventSchema).max(500),
  })
  .refine((p) => {
    const q = p.requested;
    return (
      p.feed === eventFeed(q) &&
      p.rows.length + p.skipped + (p.excluded ?? 0) === p.matched &&
      new Set(p.rows.map((row) => row.sourceId)).size === p.rows.length &&
      p.rows.every((row) =>
        row.category === 'COMPANY'
          ? 'cik' in q && row.cik === q.cik && row.symbol === q.symbol
          : 'category' in q && row.category === q.category,
      )
    );
  });
export type EventPage = z.infer<typeof EventPageSchema>;
export function publicationOrAcceptance(row: PublicEvent): string {
  return row.category === 'COMPANY' ? row.acceptedAt : row.publishedAt;
}
export const EventReadSchema = z
  .strictObject({
    source: z.enum(['sec', 'federalreserve']),
    asOf: z.null(),
    receivedAt: at,
    mode: z.literal('live'),
    data: EventPageSchema,
    missing: z.array(z.string().min(1).max(200)).max(10),
    complete: z.boolean(),
  })
  .refine(
    (r) =>
      r.source === ('cik' in r.data.requested ? 'sec' : 'federalreserve') &&
      r.complete === (r.data.skipped === 0) &&
      r.data.rows.every(
        (row) => Date.parse(publicationOrAcceptance(row)) <= Date.parse(r.receivedAt),
      ),
  );
export type EventRead = z.infer<typeof EventReadSchema>;
export function matchesEvent(read: EventRead, q: PolicyLookup | DisclosureLookup): boolean {
  const k = read.data.requested;
  return 'cik' in q
    ? 'cik' in k && q.symbol === k.symbol && q.cik === k.cik
    : 'category' in k && q.category === k.category;
}
export type EventCategory = z.infer<typeof EventCategorySchema>;
export function sourceQuery(
  q: PublicEventQuery,
  c: EventCategory,
): PolicyLookup | DisclosureLookup | undefined {
  return c === 'COMPANY' ? q.company : { category: c };
}
export const PublicEventsReportSchema = z
  .strictObject({
    query: PublicEventQuerySchema,
    results: z
      .array(
        z.strictObject({
          category: EventCategorySchema,
          read: EventReadSchema.nullable(),
          issue: z.enum(['UNAVAILABLE', 'UNVERIFIED', 'INVALID_SOURCE']).nullable(),
        }),
      )
      .min(1)
      .max(3),
  })
  .refine(
    (report) =>
      report.results.length === report.query.categories.length &&
      report.results.every((row, i) => {
        const q = sourceQuery(report.query, row.category);
        return (
          !!q &&
          row.category === report.query.categories[i] &&
          (row.read
            ? row.issue === null &&
              (report.query.filter !== undefined || row.read.data.excluded === undefined) &&
              row.read.data.rows.every((e) => matchesEventFilter(e, report.query.filter)) &&
              matchesEvent(row.read, q)
            : row.issue !== null)
        );
      }),
  );
export type PublicEventsReport = z.infer<typeof PublicEventsReportSchema>;

export function eventOn(row: PublicEvent, field: EventFilter['dateField']): string | null {
  switch (field) {
    case 'OCCURRENCE':
      return row.category === 'COMPANY' ? row.occurredOn : null;
    case 'PUBLICATION':
      return row.category === 'COMPANY' ? null : row.publishedAt.slice(0, 10);
    case 'REVISION':
      return row.category === 'COMPANY' ? (row.revisedAt?.slice(0, 10) ?? null) : null;
    case 'FILING':
      return row.category === 'COMPANY' ? row.filedOn : null;
    case 'ACCEPTANCE':
      return row.category === 'COMPANY' ? row.acceptedAt.slice(0, 10) : null;
    default:
      return publicationOrAcceptance(row).slice(0, 10);
  }
}
/** Short search hints for selected items of the SEC Form 8-K, not issuer statements. */
export const eventItemHints = {
  '1.01': ['重要协议签订', 'Material agreement signed', '重大協議簽訂'],
  '1.05': ['重大网络安全事件', 'Material cybersecurity incident', '重大網路安全事件'],
  '2.01': ['资产收购或处置完成', 'Acquisition or disposal completed', '資產收購或處置完成'],
  '2.02': ['经营业绩与财务状况', 'Results and financial position', '營運業績與財務狀況'],
  '5.02': [
    '董事或高管变动及薪酬安排',
    'Board, executive or compensation changes',
    '董事或高階主管異動及薪酬安排',
  ],
  '5.03': ['章程或财年变更', 'Charter, bylaws or fiscal year changes', '章程或會計年度變更'],
  '5.07': ['持有人表决事项', 'Security holder voting', '持有人表決事項'],
  '7.01': ['公平披露规则相关信息', 'Regulation FD notice', '公平揭露規則相關資訊'],
  '8.01': ['其他公司事件', 'Other company events', '其他公司事件'],
  '9.01': ['财务报表与附件', 'Financial reports and attachments', '財務報表與附件'],
} as const;
export function itemHints(code: string): readonly string[] {
  return Object.hasOwn(eventItemHints, code)
    ? eventItemHints[code as keyof typeof eventItemHints]
    : [];
}
export function matchesEventFilter(row: PublicEvent, f: EventFilter = {}): boolean {
  const when = eventOn(row, f.dateField);
  if (!when || (f.from && when < f.from) || (f.to && when > f.to)) return false;
  const terms = [
    row.title,
    row.sourceId,
    row.category,
    row.url,
    ...(row.category === 'COMPANY'
      ? [row.symbol, row.cik, row.issuer, row.form, ...row.items, ...row.items.flatMap(itemHints)]
      : [row.category === 'MACRO' ? 'Monetary Policy' : 'Banking and Consumer Regulatory Policy']),
  ]
    .join(' ')
    .toLowerCase();
  return (
    !f.keyword ||
    f.keyword
      .toLowerCase()
      .split(/\s+/)
      .every((k) => terms.includes(k))
  );
}
