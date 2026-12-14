import { z } from 'zod';
import { AccessScopesSchema } from './access-scopes.ts';

export function pageInteger(min: number, max: number): z.ZodType<number> {
  return z
    .union([
      z.number(),
      z
        .string()
        .regex(/^\d{1,16}$/)
        .transform(Number),
    ])
    .pipe(z.number().int().min(min).max(max));
}
export const scopeParameter = z
  .string()
  .transform((raw) => (raw === '' ? [] : raw.split(',')))
  .pipe(AccessScopesSchema.refine((scopes) => new Set(scopes).size === scopes.length));
/** Sparse pages are allowed, stalled cursors and inconsistent remaining counts are not. */
export function consistentPage(page: {
  items: readonly unknown[];
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}): boolean {
  const size = page.items.length;
  return (
    size <= page.limit &&
    size <= Math.max(0, page.total - page.offset) &&
    (!page.hasMore || size > 0) &&
    page.hasMore === page.offset + size < page.total
  );
}
const segment = z
  .string()
  .min(1)
  .max(160)
  .regex(/^[^/\\\u0000-\u001f\u007f]+$/);
const parameterRoutes = new Set([
  '/api/chats',
  '/api/inbox',
  '/api/inbox/notifications',
  '/api/inbox/notices',
  '/api/accounts',
  '/api/positions/brief',
  '/api/workspace/chats/search',
  '/api/human/wheel-rolls',
  '/api/order-drafts',
  '/api/strategies',
  '/api/watchlist',
  '/api/strategy-allocations',
  '/api/strategy-monitors',
]);
const streamed = /^\/api\/chats\/[^/]+\/turns(?:\/current|\/[^/]+\/events)?$/;
/** The only read routes with a query grammar. Endpoint schemas validate the decoded values. */
export function validRequestTarget(method: string, url: URL): boolean {
  try {
    if (url.pathname.startsWith('/api/')) {
      const parts = url.pathname.slice(5).split('/');
      if (parts.some((piece) => !segment.safeParse(decodeURIComponent(piece)).success))
        return false;
    }
    if (!url.search) return true;
    if (
      !['GET', 'HEAD'].includes(method) ||
      (!parameterRoutes.has(url.pathname) && !streamed.test(url.pathname))
    )
      return false;
    // URLSearchParams would otherwise silently replace malformed percent-encoded UTF-8.
    decodeURIComponent(url.search);
    const seen = new Set<string>();
    for (const [key, value] of url.searchParams) {
      if (!key || seen.has(key) || /[\u0000-\u001f\u007f]/.test(key + value)) return false;
      seen.add(key);
    }
    return true;
  } catch {
    return false;
  }
}
