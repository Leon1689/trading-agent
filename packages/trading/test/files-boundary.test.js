import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createFileService, parseCsv, inspectEvents } from '../files.js';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'files-port-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  const files = createFileService(store, { imageBytes: 1024, textFileBytes: 4096, listLimit: 200 });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { files, store };
}

test('CSV parser preserves quoted newline and escaped quote while keeping formulas as inert text', () => {
  assert.deepEqual(parseCsv('\uFEFFid,note\r\na,"line one\nline ""two"""\r\nb,=2+2'), [
    { id: 'a', note: 'line one\nline "two"' },
    { id: 'b', note: '=2+2' },
  ]);
  for (const content of ['id,id\na,b', '__proto__,v\nx,y', 'id,note\na,"unterminated']) {
    assert.throws(() => parseCsv(content), { code: 'INVALID_CSV' });
  }
});

test('event cash arithmetic stays exact per currency and rejects conflicts or fractions below cents', () => {
  const rows = [
    { event_id: 'e1', currency: 'USD', amount: '200' },
    { event_id: 'e2', currency: 'USD', amount: '-50' },
    { event_id: 'e3', currency: 'USD', amount: '-10' },
    { event_id: 'e1', currency: 'USD', amount: '200' },
    { event_id: 'e4', currency: 'EUR', amount: '0.01' },
  ];
  const result = inspectEvents(rows);
  assert.deepEqual(result.totals, { USD: '140.00', EUR: '0.01' });
  assert.equal(result.uniqueEvents, 4);
  assert.equal(result.duplicates, 1);
  assert.equal(result.ledgerUpdated, false);
  assert.throws(
    () => inspectEvents([...rows, { event_id: 'e1', currency: 'USD', amount: '201' }]),
    { code: 'EVENT_CONFLICT' },
  );
  assert.throws(() => inspectEvents([{ id: 'x', currency: 'USD', amount: '0.001' }]), {
    code: 'INVALID_AMOUNT',
  });
});

test('typed import keeps exact source bytes, returns summaries, and never writes ledger records', (t) => {
  const { files, store } = fixture(t);
  const content = 'event_id,currency,amount\r\ne1,USD,0.10\r\ne2,USD,0.20\r\n';
  const imported = files.import({ name: 'events.csv', content });
  assert.equal(files.get(imported.id).content, content);
  assert.deepEqual(files.inspectEvents(imported.id).totals, { USD: '0.30' });
  assert.equal(files.list()[0].content, undefined);
  assert.equal(files.list()[0].parsed, undefined);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(store.list('ledger').length, 0);
});

test('path names, invalid image signatures, overflowing JSON and conflicting payloads fail before persistence', (t) => {
  const { files, store } = fixture(t);
  assert.throws(() => files.import({ name: '../escape.txt', content: 'x' }), {
    code: 'INVALID_NAME',
  });
  assert.throws(
    () =>
      files.import({
        name: 'x.png',
        mimeType: 'image/png',
        dataBase64: Buffer.from('not an image').toString('base64'),
      }),
    { code: 'INVALID_IMAGE' },
  );
  assert.throws(() => files.import({ name: 'overflow.json', content: '{"amount":1e999}' }), {
    code: 'INVALID_JSON',
  });
  assert.throws(
    () =>
      files.import({
        name: 'overflow.jsonl',
        mimeType: 'application/x-ndjson',
        content: '{"amount":1e999}\n',
      }),
    { code: 'INVALID_JSON' },
  );
  assert.throws(() => files.import({ name: 'x.txt', content: 'x', dataBase64: 'AAAA' }), {
    code: 'CONFLICTING_FILE_CONTENT',
  });
  assert.deepEqual(store.list('file'), []);
});

test('GIF import and shared canonical image boundaries preserve bytes and reject ambiguous encodings', async (t) => {
  const { decodeImageBytes } = await import('../../contracts/src/image-bytes.ts');
  const { files, store } = fixture(t);
  const gif = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const bytes = Buffer.from(gif, 'base64');
  assert.deepEqual(Buffer.from(decodeImageBytes(gif, 'image/gif', bytes.length)), bytes);
  assert.equal(decodeImageBytes(gif, 'image/gif', bytes.length - 1), null);
  for (const value of [
    'iVBORw0KGgp=',
    'iVBORw0KGgo',
    'iVBORw0KGgo=\n',
    'data:image/png;base64,iVBORw0KGgo=',
  ]) {
    assert.equal(decodeImageBytes(value, 'image/png', 1024), null);
    assert.throws(
      () => files.import({ name: 'bad.png', mimeType: 'image/png', dataBase64: value }),
      { code: 'INVALID_IMAGE' },
    );
  }
  assert.equal(store.list('file').length, 0);
  const entry = files.import({ name: 'small.gif', mimeType: 'image/gif', dataBase64: gif });
  assert.equal(files.get(entry.id).dataBase64, gif);
  assert.equal(files.list()[0].dataBase64, undefined);
  assert.equal(files.list()[0].mimeType, 'image/gif');
  assert.equal(store.list('order').length, 0);
});
