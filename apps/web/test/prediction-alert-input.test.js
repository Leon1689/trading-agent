import test from 'node:test';
import assert from 'node:assert/strict';
import {
  predictionAlertContext,
  buildPredictionAlertInput,
  alertLocalTime,
} from '../src/features/inbox/prediction-alert-input.ts';

const context = predictionAlertContext({
  platform: 'kalshi',
  id: 'EVENT-X',
  title: 'Fixture event',
  outcomes: [{ label: 'Yes' }, { label: 'No' }],
});
function form(values = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: 'Event alert',
    outcome: 1,
    quote: 'ask',
    comparator: 'lte',
    threshold: 0.4,
    interval: 5,
    maxAge: 3,
    timezone: 'Asia/Shanghai',
    ...values,
  }))
    data.set(key, String(value));
  return data;
}
test('prediction alert form preserves explicit outcome, quote, zero price and minute intervals without percent conversion', () => {
  const input = buildPredictionAlertInput(context, form({ threshold: 0 }));
  assert.equal(input.threshold, 0);
  const decimal = buildPredictionAlertInput(
    context,
    form({ threshold: '0.6000', interval: '0.5', maxAge: '.75' }),
  );
  assert.equal(decimal.threshold, 0.6);
  assert.equal(decimal.intervalMs, 30000);
  assert.equal(decimal.maxAgeMs, 45000);
  assert.equal(input.prediction.outcomeLabel, 'No');
  assert.equal(input.prediction.quote, 'ask');
  assert.equal(input.field, 'data.0.outcomes.1.ask');
  assert.equal(input.intervalMs, 300000);
  assert.equal(input.maxAgeMs, 180000);
  assert.deepEqual(input.sourceArgs, { platform: 'kalshi', id: 'EVENT-X' });
  assert.equal(input.timezone, 'Asia/Shanghai');
  for (const values of [
    { threshold: '' },
    { threshold: 40 },
    { threshold: '0x1' },
    { threshold: '6e-1' },
    { interval: '1e2' },
    { maxAge: 'Infinity' },
    { outcome: '' },
    { outcome: 99 },
    { timezone: '' },
    { timezone: 'bad/time' },
  ])
    assert.throws(() => buildPredictionAlertInput(context, form(values)));
  assert.equal(predictionAlertContext({ platform: 'unknown', id: 'X', outcomes: [] }), null);
});
test('alert timestamps honor selected timezone and keep unknown or unconfigured times explicit', () => {
  assert.match(alertLocalTime('2026-12-06T00:00:00Z', 'Asia/Shanghai'), /08:00:00/);
  assert.match(alertLocalTime('2026-12-06T00:00:00Z', 'America/New_York'), /19:00:00/);
  assert.equal(alertLocalTime(null, 'Asia/Shanghai'), '未知');
  assert.match(alertLocalTime('2026-12-06T00:00:00Z', undefined), /显示时区未配置/);
});
