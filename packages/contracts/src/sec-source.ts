import { z } from 'zod';
const list = z.array(z.string()).max(5000);
export const SecIndexSchema = z.object({
  cik: z.string().regex(/^\d{10}$/),
  name: z.string().trim().min(1).max(500),
  tickers: z.array(z.string()).max(2000),
  filings: z.object({
    recent: z
      .object({
        form: list,
        filingDate: list,
        reportDate: list,
        acceptanceDateTime: list,
        accessionNumber: list,
        primaryDocument: list,
      })
      .refine((r) => Object.values(r).every((a) => a.length === r.form.length)),
  }),
});
export const SecFactsSchema = z.object({
  cik: z.number().int().positive().max(9999999999),
  entityName: z.string().trim().min(1).max(500),
  facts: z.object({ 'us-gaap': z.record(z.string(), z.unknown()) }),
});
export const SecUnitsSchema = z.object({
  units: z.record(z.string().min(1).max(60), z.array(z.unknown()).max(50000)),
});
export const SecFactSchema = z.object({
  accn: z.string(),
  end: z.iso.date(),
  start: z.iso.date().optional(),
  filed: z.iso.date(),
  fp: z.string(),
  form: z.string(),
  val: z.string().regex(/^-?\d{1,32}(?:\.\d{1,24})?$/),
});
export const SecFactIdentitySchema = z.object({ accn: z.string() });
