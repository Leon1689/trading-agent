import { z } from 'zod';
export const PDF_MAX_BYTES = 2 * 1024 * 1024;
export const PDF_MAX_PAGES = 200;
export const PDF_MAX_TEXT_BYTES = 1024 * 1024;
export const PdfParseRequestSchema = z.strictObject({
  dataBase64: z
    .string()
    .min(1)
    .max(Math.ceil(PDF_MAX_BYTES / 3) * 4),
});
export const PdfExtractionSchema = z
  .strictObject({
    parser: z.literal('pdfjs-dist'),
    parserVersion: z.literal('6.5.438'),
    status: z.enum(['TEXT', 'NO_TEXT']),
    pageCount: z.number().int().min(1).max(PDF_MAX_PAGES),
    pages: z
      .array(z.strictObject({ number: z.number().int().min(1), text: z.string() }))
      .min(1)
      .max(PDF_MAX_PAGES),
  })
  .superRefine((value, context) => {
    if (
      value.pages.length !== value.pageCount ||
      value.pages.some((page, index) => page.number !== index + 1)
    )
      context.addIssue({ code: 'custom', message: 'Invalid page sequence' });
    const bytes = value.pages.reduce(
      (sum, page) => sum + new TextEncoder().encode(page.text).length,
      0,
    );
    if (bytes > PDF_MAX_TEXT_BYTES)
      context.addIssue({ code: 'custom', message: 'Extracted text exceeds limit' });
    if ((value.status === 'TEXT') !== value.pages.some((page) => page.text.trim().length > 0))
      context.addIssue({ code: 'custom', message: 'Invalid extraction status' });
  });
export type PdfExtraction = z.infer<typeof PdfExtractionSchema>;
export const PdfWorkerReplySchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), result: PdfExtractionSchema }),
  z.strictObject({
    ok: z.literal(false),
    code: z.enum([
      'PDF_PASSWORD_REQUIRED',
      'PDF_INVALID',
      'PDF_TOO_MANY_PAGES',
      'PDF_TEXT_TOO_LARGE',
    ]),
  }),
]);
export function decodePdfBytes(value: string): Uint8Array | null {
  if (
    value.length > Math.ceil(PDF_MAX_BYTES / 3) * 4 ||
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  )
    return null;
  try {
    const binary = atob(value);
    if (
      !binary.length ||
      binary.length > PDF_MAX_BYTES ||
      btoa(binary) !== value ||
      !/^%PDF-(?:1\.[0-7]|2\.0)/.test(binary.slice(0, 8))
    )
      return null;
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}
