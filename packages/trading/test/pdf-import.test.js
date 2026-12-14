import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { TradingStore } from '../storage.js';
import { createFileService } from '../files.js';
import { readPdfText } from '../../permissions/src/pdf-text-reader.ts';
import { createPdfParserPlan } from '../../permissions/src/pdf-parser-plan.ts';
import {
  decodePdfBytes,
  PDF_MAX_BYTES,
  PdfExtractionSchema,
} from '../../contracts/src/pdf-document.ts';
import { pdfFixture } from './pdf-fixture.js';
const input = (bytes) => ({ dataBase64: bytes.toString('base64') });
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'pdf-import-'));
  const store = new TradingStore(join(home, 'files.sqlite'));
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    store,
    home,
    files: createFileService(store, { imageBytes: 1024, textFileBytes: 1024 * 1024 }),
  };
}

test('isolated PDF text extraction preserves page identity and original bytes for subsequent scoped research', async (t) => {
  const { files, store } = fixture(t);
  const bytes = pdfFixture(['FIRST 123.45', 'SECOND 67.89']);
  const saved = await files.importDocument(
    { name: 'research.pdf', mimeType: 'application/pdf', ...input(bytes) },
    readPdfText,
  );
  assert.equal(saved.pdf.pageCount, 2);
  assert.deepEqual(
    saved.pdf.pages.map((p) => p.text),
    ['FIRST 123.45', 'SECOND 67.89'],
  );
  assert.match(saved.content, /\[PDF page 1\/2\]\nFIRST 123.45/);
  assert.match(saved.content, /\[PDF page 2\/2\]\nSECOND 67.89/);
  assert.equal(saved.checksum, createHash('sha256').update(bytes).digest('hex'));
  assert.deepEqual(Buffer.from(files.get(saved.id).dataBase64, 'base64'), bytes);
  const summary = files.list()[0];
  assert.equal(summary.pdf.pages, undefined);
  assert.equal(summary.content, undefined);
  assert.equal(summary.dataBase64, undefined);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(store.list('approval').length, 0);
});

test('blank or scanned pages are explicitly NO_TEXT and are never treated as an empty successful fact', async (t) => {
  const { files } = fixture(t);
  const result = await files.importDocument(
    { name: 'scan.pdf', mimeType: 'application/pdf', ...input(pdfFixture([''])) },
    readPdfText,
  );
  assert.equal(result.pdf.status, 'NO_TEXT');
  assert.match(result.content, /需要OCR/);
  assert.equal(result.pdf.pageCount, 1);
});

test('PDF encoding, names, size, page limit and broken documents fail without saving partial records', async (t) => {
  const { files } = fixture(t);
  let parserCalls = 0;
  const parse = async () => {
    parserCalls++;
    throw Error('should not parse');
  };
  for (const document of [
    { name: '../bad.pdf', mimeType: 'application/pdf', ...input(pdfFixture()) },
    { name: 'bad.pdf', mimeType: 'application/pdf', dataBase64: 'AAAA' },
    { name: 'bad.pdf', mimeType: 'application/pdf', content: 'pretend' },
    { name: 'large.pdf', mimeType: 'application/pdf', ...input(Buffer.alloc(PDF_MAX_BYTES + 1)) },
  ])
    await assert.rejects(() => files.importDocument(document, parse));
  assert.equal(parserCalls, 0);
  assert.equal(decodePdfBytes('JVBERi0xLjc=' + '\n'), null);
  await assert.rejects(readPdfText(input(Buffer.from('%PDF-1.7\nnot-a-document'))), {
    code: 'PDF_INVALID',
  });
  await assert.rejects(
    files.importDocument(
      {
        name: 'pages.pdf',
        mimeType: 'application/pdf',
        ...input(pdfFixture(Array.from({ length: 201 }, () => ''))),
      },
      readPdfText,
    ),
    { code: 'PDF_TOO_MANY_PAGES' },
  );
  assert.deepEqual(files.list(), []);
});

test('cancellation before persistence and parser concurrency limits leave no background write', async (t) => {
  const { files } = fixture(t);
  const controller = new AbortController();
  const request = input(pdfFixture());
  const pending = files.importDocument(
    { name: 'cancel.pdf', mimeType: 'application/pdf', ...request },
    async () => {
      controller.abort();
      return {
        parser: 'pdfjs-dist',
        parserVersion: '6.5.438',
        status: 'TEXT',
        pageCount: 1,
        pages: [{ number: 1, text: 'cancelled' }],
      };
    },
    controller.signal,
  );
  await assert.rejects(pending);
  assert.deepEqual(files.list(), []);
  const abort = new AbortController();
  const parsing = readPdfText(request, abort.signal);
  abort.abort();
  await assert.rejects(parsing, { code: 'PDF_CANCELLED' });
  const results = await Promise.allSettled([
    readPdfText(request),
    readPdfText(request),
    readPdfText(request),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    ['fulfilled', 'fulfilled', 'rejected'],
  );
  assert.equal(results[2].reason.code, 'PDF_BUSY');
});

test('PDF parser sandbox denies private file reads/writes, network, process forks and parent credentials', async (t) => {
  const { home } = fixture(t);
  const secret = join(home, 'private.txt');
  writeFileSync(secret, 'SYNTHETIC_SECRET');
  const server = createServer((_request, response) => response.end('reachable'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/`;
  assert.equal(await (await fetch(url)).text(), 'reachable');
  const previous = process.env.SYNTHETIC_PARENT_KEY;
  process.env.SYNTHETIC_PARENT_KEY = 'private-fixture';
  t.after(() => {
    if (previous === undefined) delete process.env.SYNTHETIC_PARENT_KEY;
    else process.env.SYNTHETIC_PARENT_KEY = previous;
  });
  const plan = createPdfParserPlan();
  const probe = `import{readFileSync,writeFileSync}from'node:fs';import{spawnSync}from'node:child_process';let r=false,w=false;try{readFileSync(${JSON.stringify(secret)})}catch{r=true}try{writeFileSync(${JSON.stringify(secret)},'changed')}catch{w=true}let network=false;try{await fetch(${JSON.stringify(url)})}catch{network=true}const fork=spawnSync(process.execPath,['-e','process.exit(0)']);console.log(JSON.stringify({r,w,network,forkDenied:!!fork.error,noKey:!process.env.SYNTHETIC_PARENT_KEY}));`;
  const { stdout: output } = await promisify(execFile)(
    plan.command,
    [...plan.args.slice(0, -1), '--input-type=module', '-e', probe],
    { ...plan.options, encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(output), {
    r: true,
    w: true,
    network: true,
    forkDenied: true,
    noKey: true,
  });
  assert.equal(readFileSync(secret, 'utf8'), 'SYNTHETIC_SECRET');
});

test('PDF document actions stay inert and invalid parser page metadata is rejected', async () => {
  const data = await readPdfText(
    input(pdfFixture(['inert action'], { action: 'throw new Error("must not run")' })),
  );
  assert.equal(data.pages[0].text, 'inert action');
  assert.throws(() => PdfExtractionSchema.parse({ ...data, pageCount: 2 }));
  assert.throws(() => PdfExtractionSchema.parse({ ...data, status: 'NO_TEXT' }));
});

test('encrypted PDF is rejected explicitly and never saved with guessed or requested passwords', async (t) => {
  const { files } = fixture(t);
  await assert.rejects(
    files.importDocument(
      {
        name: 'encrypted.pdf',
        mimeType: 'application/pdf',
        ...input(pdfFixture(['encrypted'], { encrypted: true })),
      },
      readPdfText,
    ),
    { code: 'PDF_PASSWORD_REQUIRED' },
  );
  assert.deepEqual(files.list(), []);
});
