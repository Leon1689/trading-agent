import {
  getDocument,
  GlobalWorkerOptions,
  PasswordException,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  PdfParseRequestSchema,
  PdfExtractionSchema,
  PDF_MAX_BYTES,
  PDF_MAX_PAGES,
  PDF_MAX_TEXT_BYTES,
  decodePdfBytes,
} from '../../contracts/src/pdf-document.ts';

/** Isolated parser entry: stdin bytes only; never invoke PDF JavaScript, actions, forms or links. */
async function main(): Promise<{
  parser: 'pdfjs-dist';
  parserVersion: '6.5.438';
  status: 'TEXT' | 'NO_TEXT';
  pageCount: number;
  pages: { number: number; text: string }[];
}> {
  let encoded = '';
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > Math.ceil(PDF_MAX_BYTES / 3) * 4 + 1024) throw Error('PDF_INVALID');
    encoded += chunk.toString('utf8');
  }
  const request = PdfParseRequestSchema.parse(JSON.parse(encoded));
  const bytes = decodePdfBytes(request.dataBase64);
  if (!bytes) throw Error('PDF_INVALID');
  const library = dirname(
    dirname(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/legacy/build/pdf.mjs')))),
  );
  GlobalWorkerOptions.workerSrc = pathToFileURL(join(library, 'legacy/build/pdf.worker.mjs')).href;
  const task = getDocument({
    data: bytes,
    verbosity: 0,
    stopAtErrors: true,
    disableFontFace: true,
    useSystemFonts: false,
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
    cMapUrl: join(library, 'cmaps') + '/',
    cMapPacked: true,
    standardFontDataUrl: join(library, 'standard_fonts') + '/',
  });
  try {
    const document = await task.promise;
    if (document.numPages > PDF_MAX_PAGES) throw Error('PDF_TOO_MANY_PAGES');
    const pages: Array<{ number: number; text: string }> = [];
    let textBytes = 0;
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      let text = '';
      for (const item of content.items) {
        if ('str' in item) {
          const part = item.str + (item.hasEOL ? '\n' : ' ');
          textBytes += Buffer.byteLength(part);
          if (textBytes > PDF_MAX_TEXT_BYTES) throw Error('PDF_TEXT_TOO_LARGE');
          text += part;
        }
      }
      pages.push({ number, text: text.trim() });
      page.cleanup();
    }
    return PdfExtractionSchema.parse({
      parser: 'pdfjs-dist',
      parserVersion: '6.5.438',
      status: pages.some((page) => page.text.trim()) ? 'TEXT' : 'NO_TEXT',
      pageCount: document.numPages,
      pages,
    });
  } finally {
    await task.destroy();
  }
}
try {
  process.stdout.write(JSON.stringify({ ok: true, result: await main() }));
} catch (error) {
  const allowed = ['PDF_TOO_MANY_PAGES', 'PDF_TEXT_TOO_LARGE'];
  const code =
    error instanceof PasswordException
      ? 'PDF_PASSWORD_REQUIRED'
      : error instanceof Error && allowed.includes(error.message)
        ? error.message
        : 'PDF_INVALID';
  process.stdout.write(JSON.stringify({ ok: false, code }));
}
