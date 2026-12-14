import { z } from 'zod';
import {
  EventIndexDetailsSchema,
  EventPageSchema,
  PublicEventSchema,
  PolicyLookupSchema,
  DisclosureLookupSchema,
  eventFeed,
  policySources,
  PolicyItemSchema,
} from '../../contracts/src/public-events.ts';
import type { PublicEvent, EventPage } from '../../contracts/src/public-events.ts';
import { filingUrl } from '../../contracts/src/filings.ts';
import { SecIndexSchema } from '../../contracts/src/sec-source.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import { reject, envelope, type ProviderEnvelope } from './provider-values.ts';

function pack(source: 'sec' | 'federalreserve', page: EventPage): ProviderEnvelope<EventPage> {
  const checked = EventPageSchema.safeParse(page);
  if (!checked.success)
    reject('UPSTREAM_SCHEMA', 'Official index does not match selected source', 502);
  return envelope(source, checked.data, {
    complete: !page.skipped,
    missing: page.skipped ? ['event_index_rows_skipped'] : [],
  });
}
export async function readPolicy(
  transport: ReadOnlyTransport,
  args: unknown,
  signal?: AbortSignal,
): Promise<ProviderEnvelope<EventPage>> {
  const q = PolicyLookupSchema.parse(args);
  const started = performance.now();
  const raw = await transport.get('federalreserve', policySources[q.category].path, {}, {}, signal);
  const items = z.array(PolicyItemSchema).max(200).safeParse(raw);
  if (!items.success) reject('UPSTREAM_SCHEMA', 'Invalid public policy list', 502);
  const rows = items.data.map((v) => ({
    category: q.category,
    title: v.title,
    sourceId: v.link,
    url: v.link,
    publishedAt: v.publishedAt,
  }));
  return pack('federalreserve', {
    requested: q,
    feed: eventFeed(q),
    readDurationMs: Math.round(performance.now() - started),
    matched: rows.length,
    skipped: 0,
    rows,
  });
}
export async function readDisclosures(
  transport: ReadOnlyTransport,
  args: unknown,
  signal?: AbortSignal,
): Promise<ProviderEnvelope<EventPage>> {
  const q = DisclosureLookupSchema.parse(args);
  const started = performance.now();
  const raw = await transport.get('sec', '/submissions/CIK' + q.cik + '.json', {}, {}, signal);
  const index = SecIndexSchema.safeParse(raw);
  if (!index.success || index.data.cik !== q.cik || !index.data.tickers.includes(q.symbol))
    reject('UPSTREAM_SCHEMA', 'Disclosure index issuer mismatch', 502);
  const details = EventIndexDetailsSchema.safeParse(raw);
  if (
    !details.success ||
    Object.values(details.data.filings.recent).some(
      (a) => a && a.length !== index.data.filings.recent.form.length,
    )
  )
    reject('UPSTREAM_SCHEMA', 'Disclosure index columns not aligned', 502);
  const recent = { ...index.data.filings.recent, ...details.data.filings.recent };
  let matched = 0;
  const rows: PublicEvent[] = [];
  const seen = new Set<string>();
  for (const [i, form] of recent.form.entries()) {
    if (form !== '8-K' && form !== '8-K/A') continue;
    matched++;
    const sourceId = recent.accessionNumber[i];
    const file = recent.primaryDocument[i];
    if (!sourceId || !file) continue;
    if (seen.has(sourceId)) reject('UPSTREAM_SCHEMA', 'Duplicate disclosure identifier', 502);
    seen.add(sourceId);
    const items = recent.items?.[i]?.trim();
    const row = PublicEventSchema.safeParse({
      category: 'COMPANY',
      ...q,
      issuer: index.data.name,
      form,
      sourceId,
      file,
      title: recent.primaryDocDescription?.[i]?.trim() || form,
      url: filingUrl(q.cik, sourceId, file),
      items: items ? items.split(',').map((s) => s.trim()) : [],
      filedOn: recent.filingDate[i],
      occurredOn: recent.reportDate[i] || null,
      acceptedAt: recent.acceptanceDateTime[i],
      revisedAt: form === '8-K/A' ? recent.acceptanceDateTime[i] : null,
    });
    if (row.success && rows.length < 500) rows.push(row.data);
  }
  if (matched && !rows.length) reject('UPSTREAM_SCHEMA', 'No usable 8-K records in index', 502);
  return pack('sec', {
    requested: q,
    feed: eventFeed(q),
    readDurationMs: Math.round(performance.now() - started),
    matched,
    skipped: matched - rows.length,
    rows,
  });
}
