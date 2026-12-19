import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { applyChange, isAlertId, alertLimit } from '../src/mobile/alert-history.ts';

const item = (at) => ({ id: randomUUID(), at, read: false });
const receive = (rows, entry) => applyChange(rows, { type: 'received', item: entry });

test('phone history accepts only its three local fields, never a message, a URL, an invalid time or a server ID', () => {
  const a = item(8);
  assert.equal(isAlertId(a.id), true);
  const cases = [
    null,
    {},
    1,
    undefined,
    'x',
    { ...a, id: 'desktop-8' },
    { ...a, id: a.id + '/extra' },
    { ...a, id: a.id + '\n' },
    { ...a, at: 0 },
    { ...a, at: NaN },
    { ...a, at: Number.MAX_SAFE_INTEGER },
    { ...a, read: 0 },
    { ...a, body: 'unknown' },
    { ...a, url: 'https://example.invalid/' },
  ];
  assert.deepEqual(applyChange([...cases, a]), [a]);
  for (const bad of cases) assert.deepEqual(receive([], bad), []);
  assert.deepEqual(applyChange({ body: 'unsafe' }), []);
});

test('phone history caps the most recent 50, orders concurrent arrivals, and keeps same-time alerts separate', () => {
  assert.equal(alertLimit, 50);
  const entries = Array.from({ length: 56 }, (_, i) => item(i + 1));
  let rows = [];
  for (const e of entries.slice().reverse()) rows = receive(rows, e);
  assert.deepEqual(rows, entries.slice(-50).reverse());
  const concurrent = item(56);
  assert.deepEqual(receive(rows, concurrent).slice(0, 2), [concurrent, entries.at(-1)]);
  const next = applyChange(rows, { type: 'read', ids: [entries.at(-1).id] });
  assert.deepEqual(receive(next, entries.at(-1)), next);
  assert.equal(next[0].read, true);
  assert.equal(rows[0].read, false);
});

test('read all and clear are bound to the visible snapshot and never consume a new push', () => {
  const first = item(1);
  const other = item(2);
  const latest = item(3);
  const ids = [first.id, other.id];
  const rows = [latest, other, first];
  const read = applyChange(rows, { type: 'read', ids });
  assert.deepEqual(
    read.map((x) => x.read),
    [false, true, true],
  );
  assert.deepEqual(applyChange(read, { type: 'clear', ids }), [latest]);
  assert.deepEqual(applyChange(rows, { type: 'read', ids: [] }), rows);
});
