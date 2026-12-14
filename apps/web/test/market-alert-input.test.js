import test from 'node:test';
import assert from 'node:assert/strict';
import { stockAlertInput, newsAlertInput } from '../src/features/inbox/market-alert-input.ts';
import { newsNotificationArticlesSchema } from '../../../packages/contracts/src/alerts.ts';
const form = (patch = {}) => {
  const value = new FormData();
  for (const [k, v] of Object.entries({
    name: 'test',
    symbol: 'aaa',
    threshold: '100',
    interval: '1',
    maxAge: '5',
    currency: 'usd',
    comparator: 'gte',
    timezone: 'Asia/Shanghai',
    since: '2026-12-08T00:00:00+08:00',
    lookback: '24',
    ...patch,
  }))
    value.set(k, v);
  return value;
};
test('stock form binds explicit currency/timezone and does not invent missing investment parameters', () => {
  const result = stockAlertInput(form());
  assert.deepEqual(result.stock, { symbol: 'AAA', currency: 'USD', quote: 'price' });
  assert.equal(result.intervalMs, 60000);
  for (const patch of [
    { currency: '' },
    { timezone: '' },
    { threshold: '0x64' },
    { threshold: '' },
    { comparator: '' },
  ])
    assert.throws(() => stockAlertInput(form(patch)));
});
test('news form validates exact integer threshold, timezone and rolling window with literal title keyword', () => {
  const result = newsAlertInput(form({ threshold: '2', keyword: 'Results [a]' }));
  assert.equal(result.event.keyword, 'Results [a]');
  assert.equal(result.event.lookbackHours, 24);
  assert.deepEqual(result.sourceArgs, { symbol: 'AAA', limit: 100 });
  for (const patch of [
    { threshold: '1.5' },
    { lookback: '169' },
    { since: '2026-12-08 08:00:00' },
    { timezone: 'Unknown' },
  ])
    assert.throws(() => newsAlertInput(form(patch)));
});
test('persisted notification article links must remain safe and bounded', () => {
  const row = {
    symbol: 'AAA',
    title: '<script>data</script>',
    url: 'https://example.test/article',
    publisher: null,
    publishedAt: '2026-12-08T00:00:00Z',
  };
  assert.equal(newsNotificationArticlesSchema.safeParse([row]).success, true);
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,test',
    'https://name:secret@example.test',
  ])
    assert.equal(newsNotificationArticlesSchema.safeParse([{ ...row, url }]).success, false);
});
