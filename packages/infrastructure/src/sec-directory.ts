import { z } from 'zod';
import { DisclosureLookupSchema } from '../../contracts/src/public-events.ts';
import { secIssuerPath } from '../../contracts/src/read-transport.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

// A directory match is a lookup hint only. Submissions must independently list the requested symbol.
const text = z.string().max(500);
const directory = z.object({
  fields: z.tuple([
    z.literal('cik'),
    z.literal('name'),
    z.literal('ticker'),
    z.literal('exchange'),
  ]),
  data: z
    .array(
      z.tuple([
        z.number().int().positive().max(9999999999),
        text,
        text.nullable(),
        text.nullable(),
      ]),
    )
    .min(1)
    .max(100000),
});
export function issuerDirectory(transport: Pick<ReadOnlyTransport, 'get'>, enabled: boolean) {
  let validUntil = 0;
  let tickers = new Map<string, string | null>();
  return async (
    symbol: string,
    signal?: AbortSignal,
  ): Promise<{ symbol: string; cik: string } | null> => {
    signal?.throwIfAborted();
    if (!enabled || !DisclosureLookupSchema.shape.symbol.safeParse(symbol).success) return null;
    if (Date.now() >= validUntil) {
      const payload = await transport.get('sec', secIssuerPath, {}, {}, signal);
      signal?.throwIfAborted();
      const rows = directory.parse(payload);
      const next = new Map<string, string | null>();
      for (const [id, , ticker] of rows.data) {
        if (!ticker) continue;
        const hint = String(id).padStart(10, '0');
        next.set(ticker, next.has(ticker) && next.get(ticker) !== hint ? null : hint);
      }
      validUntil = Date.now() + 60 * 60 * 1000;
      tickers = next;
    }
    const cik = tickers.get(symbol);
    return cik ? { symbol, cik } : null;
  };
}
