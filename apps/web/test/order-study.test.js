import test from 'node:test';
import assert from 'node:assert/strict';
import {
  studySpec,
  studyObservation,
  studyDollars,
} from '../src/features/chat/order-study-input.ts';
import { UiInputError } from '../src/shared/input-error.ts';
import {
  combo,
  study,
  quote,
  optionQuote,
  iso,
  oco,
  cross,
  refQuote,
} from '../../../packages/trading/test/order-study-fixture.js';
function fields(rule = combo) {
  const spec = study(rule).spec;
  const form = new FormData();
  const put = (prefix, obj) => {
    for (const [k, v] of Object.entries(obj))
      if (typeof v !== 'object') form.set(prefix + k, String(v));
  };
  put('', spec);
  put('', rule);
  const legs = rule.legs ?? [rule.leg];
  form.set('count', String(legs.length));
  legs.forEach((l, i) => put('leg' + i + '-', l));
  if (rule.stop) put('', { stopTrigger: rule.stop.trigger, stopLimit: rule.stop.limit });
  if (rule.profit) put('', { profitTrigger: rule.profit.trigger, profitLimit: rule.profit.limit });
  if (rule.reference)
    put('', { referenceSymbol: rule.reference.symbol, referenceConid: rule.reference.conid });
  return form;
}
test('order study forms retain conid, ratio, option unit, fee, side, window and trigger across all branches', () => {
  for (const rule of [
    oco,
    combo,
    cross,
    { kind: 'STOP_LIMIT', leg: oco.leg, stop: oco.stop },
    { kind: 'TAKE_PROFIT_LIMIT', leg: oco.leg, profit: oco.profit },
  ]) {
    const form = fields(rule);
    assert.deepEqual(studySpec(form, 'DU1'), study(rule).spec);
  }
});
test('order study parsing rejects coerced quantities, incomplete legs and account fallback', () => {
  for (const [key, v] of [
    ['units', '1e2'],
    ['units', '+1'],
    ['leg0-ratio', '0x3'],
    ['leg1-conid', '1.1'],
    ['leg1-strike', '0.123'],
    ['leg1-multiplier', ''],
    ['count', '1'],
    ['count', '9'],
    ['netSide', ''],
    ['fees', ''],
    ['expiresAt', '2026-12-13'],
  ]) {
    const input = fields();
    input.set(key, v);
    assert.throws(() => studySpec(input, 'DU1'), UiInputError);
  }
  assert.throws(() => studySpec(fields(), 'U123'), UiInputError);
});
test('order study quote form binds exact leg identity and explicit provenance without hidden fillers', () => {
  for (const [rule, prices] of [
    [combo, [quote, optionQuote]],
    [cross, [quote, refQuote]],
    [oco, [quote]],
  ]) {
    const form = new FormData();
    const spec = study(rule).spec;
    form.set('authority', 'SYNTHETIC');
    form.set('asOf', iso());
    form.set('source', 'fixture');
    for (const p of prices)
      for (const field of ['bid', 'ask', 'last']) form.set(field + '-' + p.conid, p[field]);
    assert.deepEqual(studyObservation(form, spec, 'event').prices, prices);
    form.delete('bid-10');
    assert.throws(() => studyObservation(form, spec, 'event'), UiInputError);
  }
  assert.equal(studyDollars('-1'), '−0.01 USD');
  assert.equal(studyDollars('0'), '0.00 USD');
  assert.equal(studyDollars('9999999999999999999999'), '99999999999999999999.99 USD');
});

test('order study cutoff at midnight UTC is an allowed end but never a trigger instant in any language', async () => {
  const { studyOutcome } = await import('../../../packages/domain/src/order-study.ts');
  const { messages } = await import('../src/shared/messages.ts');
  const form = fields();
  const midnight = Date.parse(combo.legs[1].expiration + 'T00:00:00Z');
  form.set('expiresAt', new Date(midnight).toISOString());
  const spec = studySpec(form, 'DU1');
  const obs = {
    eventId: 'time',
    asOf: new Date(midnight - 1).toISOString(),
    authority: 'SYNTHETIC',
    source: 'example',
    currency: 'USD',
    session: 'REGULAR',
    prices: [quote, optionQuote],
  };
  assert.doesNotThrow(() => studyOutcome(spec, obs, midnight - 1));
  assert.throws(() => studyOutcome(spec, obs, midnight), { code: 'STUDY_TIME_INVALID' });
  form.set('expiresAt', new Date(midnight + 1).toISOString());
  assert.throws(
    () => studySpec(form, 'DU1'),
    (e) => {
      assert(e instanceof UiInputError);
      const key = e.message;
      assert.match(key, /最晚.*00:00 UTC/);
      assert.match(messages[key].en, /at or before 00:00 UTC/);
      assert.match(messages[key]['zh-TW'], /最晚.*00:00 UTC/);
      return true;
    },
  );
});
