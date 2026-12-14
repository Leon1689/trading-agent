import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  readDisplayPreference,
  writeDisplayPreference,
} from '../src/shared/display-preferences.ts';

test('display preferences retain existing amount key and persist only strict booleans, never account content', () => {
  const rows = new Map();
  const storage = {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => rows.set(key, value),
  };
  assert.equal(readDisplayPreference('positionsExpanded', true, storage), true);
  assert.equal(writeDisplayPreference('amountsHidden', true, storage), true);
  assert.equal(writeDisplayPreference('positionsExpanded', false, storage), true);
  assert.equal(writeDisplayPreference('notificationsHidden', true, storage), true);
  assert.deepEqual(
    [...rows],
    [
      ['trading.amounts-hidden', 'true'],
      ['trading.positions-expanded', 'false'],
      ['trading.notifications-hidden', 'true'],
    ],
  );
  assert.equal(readDisplayPreference('amountsHidden', false, storage), true);
  assert.equal(readDisplayPreference('positionsExpanded', true, storage), false);
  assert.equal(readDisplayPreference('notificationsHidden', false, storage), true);
  rows.set('trading.positions-expanded', '{"account":"private"}');
  assert.equal(readDisplayPreference('positionsExpanded', true, storage), true);
});

test('denied browser storage reports a non-persisted preference and preserves safe render defaults', () => {
  const storage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  assert.equal(readDisplayPreference('amountsHidden', false, storage), false);
  assert.equal(readDisplayPreference('positionsExpanded', true, storage), true);
  assert.equal(writeDisplayPreference('amountsHidden', true, storage), false);
  assert.equal(writeDisplayPreference('positionsExpanded', false, storage), false);
  assert.equal(readDisplayPreference('notificationsHidden', false, storage), false);
  assert.equal(writeDisplayPreference('notificationsHidden', true, storage), false);
});
