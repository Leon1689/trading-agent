import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeUpload } from '../src/shared/download.ts';
import { parseOrderEdit } from '../src/features/inbox/order-edit.ts';

test('text uploads preserve exact bytes as UTF-8 text and never confuse text with image base64', async () => {
  const text = 'event_id,currency,amount\r\ne1,USD,100.01\r\n';
  const value = await encodeUpload(
    new File([text], 'events.csv', { type: 'application/octet-stream' }),
  );
  assert.deepEqual(value, { name: 'events.csv', mimeType: 'text/csv', content: text });
  await assert.rejects(
    encodeUpload(new File([new Uint8Array([0xff, 0xfe])], 'invalid.txt')),
    /UTF-8/,
  );
});

test('image uploads remain binary and empty or oversize attachments are rejected locally', async () => {
  const bytes = Uint8Array.from([137, 80, 78, 71]);
  const value = await encodeUpload(new File([bytes], 'capture.png'));
  assert.equal(value.mimeType, 'image/png');
  assert.equal(value.dataBase64, 'iVBORw==');
  assert.equal('content' in value, false);
  await assert.rejects(encodeUpload(new File([], 'empty.txt')), /非空/);
  await assert.rejects(
    encodeUpload(new File([new Uint8Array(8 * 1024 * 1024 + 1)], 'large.txt')),
    /最大8 MiB/,
  );
});

test('order editor permits completion of missing contract fields but does not manufacture defaults or authority', () => {
  const form = new FormData();
  form.set('conid', '123456');
  form.set('multiplier', '100');
  form.set('strike', '210.00');
  form.set('expiration', '2027-01-15');
  form.set('right', 'CALL');
  form.set('confirmationToken', 'must-not-forward');
  const fields = parseOrderEdit(form);
  assert.deepEqual(fields, {
    conid: 123456,
    multiplier: 100,
    strike: '210.00',
    expiration: '2027-01-15',
    right: 'CALL',
  });
  assert.deepEqual(parseOrderEdit(new FormData()), {});
  form.set('conid', 'NaN');
  assert.throws(() => parseOrderEdit(form), /字段无效/);
});

test('PDF upload retains binary source and enforces its independent 2 MiB boundary', async () => {
  const bytes = new TextEncoder().encode('%PDF-1.7\nsynthetic source');
  const value = await encodeUpload(new File([bytes], 'research.PDF', { type: 'text/plain' }));
  assert.equal(value.mimeType, 'application/pdf');
  assert.deepEqual(Buffer.from(value.dataBase64, 'base64'), Buffer.from(bytes));
  assert.equal(value.content, undefined);
  await assert.rejects(
    encodeUpload(new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.pdf')),
    /2 MiB/,
  );
});
