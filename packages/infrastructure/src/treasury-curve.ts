import { z } from 'zod';
import { rateTerms, YieldDaySchema, YieldValueSchema } from '../../contracts/src/daily-sources.ts';
import type { ProviderJson } from '../../contracts/src/read-transport.ts';

function bad(): never {
  throw new Error('Invalid Treasury par yield series');
}
/** This Treasury series has simple numeric records. Deliberately do not support
 * spreadsheet expressions, quoted multi-line fields, or arbitrary user CSV. */
export function parseCurve(raw: Uint8Array, year: number): ProviderJson {
  if (raw.byteLength > 256 * 1024) return bad();
  const lines = new TextDecoder('utf-8', { fatal: true })
    .decode(raw)
    .replace(/\r?\n$/, '')
    .split(/\r?\n/);
  if (lines.length < 2 || lines.length > 367) return bad();
  const header = lines
    .shift()
    ?.split(',')
    .map((v) => (v.startsWith('"') && v.endsWith('"') ? v.slice(1, -1) : v));
  if (
    !header ||
    header[0] !== 'Date' ||
    header.length > 40 ||
    new Set(header).size !== header.length ||
    !rateTerms.every((k) => header.includes(k)) ||
    header.slice(1).some((h) => !/^\d{1,2}(?:\.5)? (?:Mo|Month|Yr)$/.test(h))
  )
    return bad();
  const found = new Set<string>();
  const days: z.infer<typeof YieldDaySchema>[] = [];
  for (const line of lines) {
    const cells = line.split(',');
    const date = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(cells[0] ?? '');
    if (!date || Number(date[3]) !== year || cells.length !== header.length) return bad();
    const day = date[3] + '-' + date[1] + '-' + date[2];
    if (!z.iso.date().safeParse(day).success || found.has(day)) return bad();
    found.add(day);
    for (const raw of cells.slice(1))
      if (raw !== '' && raw !== 'N/A' && !YieldValueSchema.safeParse(raw).success) return bad();
    const values = Object.fromEntries(
      rateTerms.map((k) => {
        const value = cells[header.indexOf(k)];
        return [k, value && value !== 'N/A' ? value : null];
      }),
    );
    days.push(YieldDaySchema.parse({ day, values }));
  }
  return days;
}
