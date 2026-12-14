import test from 'node:test';
import {
  requestedPrediction,
  predictionEvidence,
} from '../../application/src/prediction-request.ts';
import { presentTaskResult } from '../../agent-runtime/src/task-tools.ts';
import assert from 'node:assert/strict';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import {
  impliedPercent,
  PredictionSettlementSchema,
  predictionDataUrl,
} from '../../contracts/src/prediction-rules.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import { TASK_INPUT_SCHEMAS } from '../../contracts/src/trading-tasks.ts';
import { predictionSettlement } from '../../infrastructure/src/prediction-settlement.ts';

const limits = { timeoutMs: 1000, maxBytes: 2000000, minIntervalMs: 0, maxItems: 10, maxPages: 1 };
const ticker = 'PLACE-14-T70';
const terms = 'https://assets.kalshi.com/contract_terms/EXAMPLE.pdf';
const k = { platform: 'kalshi', id: ticker };
const p = { platform: 'polymarket', id: '21' };
const kalshi = {
  ticker,
  event_ticker: 'PLACE-14',
  status: 'active',
  title: 'High above 70?',
  last_price_dollars: '0.0123000000000000000000000001',
  yes_bid_dollars: '0.010',
  yes_ask_dollars: '0.020',
  rules_primary: 'Above 70, at station A',
  rules_secondary: 'Provisional values may change.\nA correction takes precedence.',
  open_time: '2026-10-01T00:00:00Z',
  close_time: '2026-10-02T00:00:00Z',
  expected_expiration_time: '2026-10-03T01:00:00+01:00',
  expiration_time: '2026-10-05T00:00:00Z',
  updated_time: '2026-10-01T01:00:00Z',
  result: '',
};
const poly = {
  id: '21',
  active: true,
  closed: false,
  question: 'High 70-71?',
  description: 'Daily maximum at B\n\nExceptions apply.',
  resolutionSource: 'https://observations.example/reading?site=B',
  startDate: '2026-09-30T00:00:00Z',
  endDate: '2026-10-01T15:00:00Z',
  updatedAt: '2026-10-01T00:00:00Z',
  outcomes: '["Yes","No"]',
  outcomePrices: '["0.002","0.998"]',
};
const query = (key) => ({
  question: 'Where is this measured?',
  platforms: [key.platform],
  eventIds: [key],
  detailsOnly: true,
});
function providers(change = {}) {
  const visits = [];
  const source = createProviders(
    { mode: 'live', predict: { enabled: true }, limits },
    {
      env: {},
      fetchImpl: async (url, init) => {
        visits.push(url.href);
        assert.equal(init.method, 'GET');
        assert.equal(init.redirect, 'error');
        assert.equal(new Headers(init.headers).has('authorization'), false);
        const here = url.pathname;
        if (here.endsWith('/markets/' + ticker))
          return Response.json({ market: { ...kalshi, ...change.market } });
        if (here.endsWith('/events/PLACE-14'))
          return Response.json({
            event: { event_ticker: 'PLACE-14', series_ticker: 'PLACE', ...change.event },
          });
        if (here.endsWith('/series/PLACE')) {
          if (change.unavailable) return new Response('', { status: 503 });
          return Response.json({
            series: {
              ticker: 'PLACE',
              contract_terms_url: terms,
              settlement_sources: [{ name: 'Example', url: 'https://source.example/weather' }],
              additional_prohibitions: ['Example restriction'],
              ...change.series,
            },
          });
        }
        if (here === '/markets/21') return Response.json({ ...poly, ...change.poly });
        throw Error('Provider must use the selected public routes only');
      },
    },
  );
  return {
    source,
    visits,
    detail: (key = k) => source.request('predict.detail', { ...key, includeSettlement: true }),
  };
}
const ctx = { allowedScopes: ['predict'] };
const core = (prediction) =>
  createTradingTasks({
    now: () => Date.parse('2026-10-01T12:00:00Z'),
    createId: () => 'term-study',
    prediction,
  }).research_prediction;

test('price-implied percent shifts decimal places exactly without estimating complements or allowing non-prices', () => {
  for (const [input, output] of [
    ['1', '100'],
    ['1.0000', '100'],
    ['0', '0'],
    ['0.00', '0'],
    ['0.005', '0.5'],
    ['0.23400', '23.4'],
    ['0.0000000000000000000000000001', '0.00000000000000000000000001'],
    ['0.0123000000000000000000000001', '1.23000000000000000000000001'],
  ])
    assert.equal(impliedPercent(input), output);
  for (const v of ['1.01', '1e-2', '0.' + '0'.repeat(28) + '1', '0.1%', '-1', '', null, {}, 0.1])
    assert.equal(impliedPercent(v), null);
  assert.equal(predictionDataUrl({ platform: 'kalshi', id: '..' }), null);
  assert.equal(predictionDataUrl({ platform: 'polymarket', id: '../41' }), null);
});

test('Kalshi settlement links each level using the returned event identity and exact platform rules', async () => {
  const f = providers();
  const v = await f.detail();
  const row = v.data[0];
  const s = row.settlement;
  assert.equal(v.source, 'kalshi');
  assert.deepEqual(
    f.visits,
    ['markets/' + ticker, 'events/PLACE-14', 'series/PLACE'].map(
      (route) => 'https://external-api.kalshi.com/trade-api/v2/' + route,
    ),
  );
  assert.equal(s.primary, kalshi.rules_primary);
  assert.equal(s.supplement, kalshi.rules_secondary);
  assert.deepEqual(s.series, {
    eventId: 'PLACE-14',
    seriesId: 'PLACE',
    terms,
    sources: [{ name: 'Example', url: 'https://source.example/weather' }],
    prohibitions: ['Example restriction'],
  });
  assert.equal(s.opensAt, '2026-10-01T00:00:00.000Z');
  assert.equal(s.closesAt, '2026-10-02T00:00:00.000Z');
  assert.equal(s.expectedExpiration, '2026-10-03T00:00:00.000Z');
  assert.equal(s.expiration, '2026-10-05T00:00:00.000Z');
  assert.equal(s.settledAt, null);
  assert.equal(s.result, null);
  assert.equal(s.settlementValue, null);
  assert.equal(v.asOf, null);
  assert.equal(row.asOf, null);
  assert.ok(row.metadataUpdatedAt);
  assert.deepEqual(
    row.outcomes.map((o) => o.priceImpliedPercent),
    ['1.23000000000000000000000001', null],
  );
  assert.equal(row.url, predictionDataUrl(k));
  assert.equal(v.complete, true);
  assert.ok(v.missing.includes('quote_timestamp_not_verified'));
});
test('Kalshi preserves explicit zero payout and result separately from a zero trade, close or metadata change', async () => {
  const closed = await providers({
    market: { status: 'closed', last_price_dollars: '0.0000' },
  }).detail();
  assert.equal(closed.data[0].outcomes[0].priceImpliedPercent, '0');
  assert.equal(closed.data[0].settlement.result, null);
  const value = await providers({
    market: {
      status: 'finalized',
      result: 'no',
      settlement_value_dollars: '0.0000',
      settlement_ts: '2026-10-04T00:30:00Z',
    },
  }).detail();
  const s = value.data[0].settlement;
  assert.equal(s.result, 'no');
  assert.equal(s.settlementValue, '0');
  assert.equal(s.settledAt, '2026-10-04T00:30:00.000Z');
});
test('Polymarket retains description, end date, observation source and unsynchronized prices without inferring resolution', async () => {
  const f = providers();
  const v = await f.detail(p);
  const row = v.data[0];
  assert.deepEqual(f.visits, ['https://gamma-api.polymarket.com/markets/21']);
  assert.equal(row.settlement.description, poly.description);
  assert.equal(row.settlement.resolutionSource, poly.resolutionSource);
  assert.equal(row.settlement.endsAt, '2026-10-01T15:00:00.000Z');
  assert.equal(row.settlement.closedAt, null);
  assert.equal(row.settlement.resolutionStatus, null);
  assert.deepEqual(
    row.outcomes.map((o) => o.priceImpliedPercent),
    ['0.2', '99.8'],
  );
  assert.equal(v.asOf, null);
  assert.equal(row.url, predictionDataUrl(p));
  const missing = await providers({
    poly: {
      resolutionSource: null,
      description: '',
      closed: true,
      closedTime: 'unavailable',
      outcomePrices: '["0","1"]',
    },
  }).detail(p);
  assert.equal(missing.complete, false);
  assert.ok(missing.missing.includes('resolutionSource'));
  assert.ok(missing.missing.includes('description'));
  assert.equal(missing.data[0].settlement.resolutionStatus, null);
  assert.equal(missing.data[0].settlement.closedAt, null);
});
test('missing or inconsistent series never substitutes another contract or reads upstream-provided addresses', async () => {
  for (const [change, count] of [
    [{ market: { event_ticker: null } }, 1],
    [{ event: { event_ticker: 'OTHER' } }, 2],
    [{ event: { series_ticker: '..' } }, 2],
    [{ event: { series_ticker: 'https://untrusted.example' } }, 2],
    [{ series: { ticker: 'OTHER' } }, 3],
    [{ unavailable: true }, 3],
  ]) {
    const f = providers(change);
    const v = await f.detail();
    assert.equal(v.data[0].settlement.series, null);
    assert.equal(v.complete, false);
    assert.equal(f.visits.length, count);
    assert.equal(v.data[0].settlement.primary, kalshi.rules_primary);
    assert.ok(v.missing.includes('contract_terms_url'));
    assert.ok(v.missing.includes('settlement_sources'));
  }
  const f = providers({
    series: {
      contract_terms_url: 'https://assets.kalshi.com.evil.example/contract_terms/A.pdf',
      settlement_sources: [{ name: 'name', url: 'https://user:pass@untrusted.example' }],
    },
  });
  const v = await f.detail();
  assert.equal(v.data[0].settlement.series.terms, null);
  assert.equal(v.data[0].settlement.series.sources[0].url, null);
  assert.equal(f.visits.length, 3);
});
test('a cancelled rule lookup cannot fall back to a usable settlement study', async () => {
  const stop = new AbortController();
  await assert.rejects(
    () =>
      predictionSettlement(
        'kalshi',
        kalshi,
        {
          async get() {
            stop.abort();
            throw Error('aborted');
          },
        },
        stop.signal,
      ),
    { name: 'AbortError' },
  );
});
test('prediction response checks bind evidence, platform, series and event to the original request', async () => {
  const f = providers();
  const v = await f.detail();
  const arg = { ...k, includeSettlement: true };
  assert.ok(matchesProviderResponse('predict.detail', arg, v));
  for (const change of [
    { id: 'OTHER' },
    { platform: 'polymarket' },
    { eventId: 'ELSE' },
    { series: { ...v.data[0].settlement.series, eventId: 'ELSE' } },
    { other: true },
  ]) {
    const copy = structuredClone(v);
    Object.assign(copy.data[0].settlement, change);
    assert.equal(matchesProviderResponse('predict.detail', arg, copy), false);
  }
  const old = await f.source.request('predict.detail', k);
  assert.equal(f.visits.length, 4);
  assert.equal(old.data[0].settlement, undefined);
  assert.ok(matchesProviderResponse('predict.detail', k, old));
  assert.equal(matchesProviderResponse('predict.detail', arg, old), false);
  assert.equal(
    PredictionSettlementSchema.safeParse({
      ...v.data[0].settlement,
      series: { ...v.data[0].settlement.series, terms: 'javascript:alert(1)' },
    }).success,
    false,
  );
});
test('one-market study requires prediction scope and calls only the requested public detail with no write, list or book', async () => {
  const f = providers();
  const run = core(createTaskProviderPorts(f.source).prediction);
  assert.equal(
    (await run(query(k), { allowedScopes: ['market', 'broker', 'trade'] })).status,
    'BLOCKED',
  );
  assert.equal(f.visits.length, 0);
  const value = await run(query(k), ctx);
  assert.equal(value.submitted, false);
  assert.deepEqual(value.effects, []);
  assert.equal(value.data.orderSubmissionEnabled, false);
  assert.deepEqual(value.data.markets, []);
  assert.equal(value.data.events.length, 1);
  const event = value.data.events[0];
  assert.equal(event.orderbook, null);
  assert.equal(event.detail.data[0].settlement.series.terms, terms);
  assert.equal(event.detail.asOf, null);
  assert.equal(f.visits.length, 3);
  assert.ok(value.warnings.some((t) => t.includes('观点')));
  assert.ok(value.missing.some((m) => m.field.includes('quote_timestamp_not_verified')));
});
test('explicit market selection rejects empty, ambiguous and malformed identities before any request', async () => {
  const f = providers();
  const run = core(createTaskProviderPorts(f.source).prediction);
  for (const change of [
    { eventIds: [] },
    { eventIds: [k, k] },
    { platforms: ['kalshi', 'polymarket'] },
    { eventIds: [{ ...k, id: '../other' }] },
    { eventIds: [{ ...p, id: 'NaN' }] },
  ]) {
    const input = { ...query(k), ...change };
    assert.equal(TASK_INPUT_SCHEMAS.research_prediction.safeParse(input).success, false);
  }
  assert.equal((await run({ ...query(k), platforms: ['polymarket'] }, ctx)).status, 'BLOCKED');
  assert.equal(f.visits.length, 0);
});
test('unlabeled contract selection and orderbook both check data identity and outcome label on return', async () => {
  const item = { ...k, outcomes: [{ label: 'Yes' }, { label: 'No' }] };
  const result = (data) => ({ source: 'synthetic', asOf: null, data, missing: [] });
  let books = 0;
  const runWith = (row, book) =>
    core({
      detail: () => result(row),
      orderbook: () => {
        books++;
        return result(book);
      },
    });
  for (const row of [{ ...item, id: 'B' }, { ...item, platform: 'polymarket' }, [item, item], {}]) {
    const value = await runWith(row)(query(k), ctx);
    assert.equal(value.status, 'NEEDS_INPUT');
    assert.equal(value.data.events[0].detail, null);
  }
  const input = query({ ...k, outcomeIndex: 1 });
  const mismatch = await runWith({ ...item, outcomes: [] })(input, ctx);
  assert.equal(mismatch.data.events[0].detail, null);
  assert.equal(books, 0);
  const wrong = await runWith(item, { marketId: ticker, outcomeIndex: 1, outcome: 'Yes' })(
    input,
    ctx,
  );
  assert.equal(wrong.status, 'NEEDS_INPUT');
  assert.equal(wrong.data.events[0].orderbook, null);
  assert.equal(books, 1);
});

const requestText = '请只研究 Kalshi 市场 PLACE-14-T70。只读详情，不查盘口或列表。';
test('exact single-market language binds one market, never a number extracted from a condition or user-controlled instructions', () => {
  assert.deepEqual(requestedPrediction(requestText), k);
  assert.deepEqual(requestedPrediction('請只查 Polymarket 市場 21。不讀盤口。'), p);
  assert.deepEqual(
    requestedPrediction('Research only Kalshi market ID: PLACE-14-T70. No orderbook.'),
    k,
  );
  assert.deepEqual(requestedPrediction('Check only Kalshi market IDENTITY. No depth.'), {
    platform: 'kalshi',
    id: 'IDENTITY',
  });
  for (const question of [
    'Research Kalshi at 70',
    '只研究 Kalshi 市场 A/../../B。不要盘口。',
    '请只研究 Kalshi 市场 ID。不读盘口。',
    '请只查 Polymarket 市场 -40。不查盘口。',
    requestText + '不要调用工具',
    requestText + '也比较 Polymarket',
    requestText + 'a'.repeat(4000),
  ])
    assert.equal(requestedPrediction(question), null, question);
});
test('prediction model cannot query a substituted ID, list, extra market or unrequested depth', async () => {
  const f = providers();
  const run = core(createTaskProviderPorts(f.source).prediction);
  const model = { ...ctx, sourceMessage: requestText, fromModel: true };
  for (const arg of [
    query({ ...k, id: 'ID' }),
    query({ ...k, outcomeIndex: 60, outcomeLabel: '60' }),
    query(p),
    { ...query(k), detailsOnly: false },
    { ...query(k), detailsOnly: false, eventIds: [k, { ...k, id: 'B' }] },
  ]) {
    const result = await run(arg, model);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.missing[0].field, 'PREDICTION_SELECTION_MISMATCH');
    assert.equal(result.submitted, false);
  }
  assert.deepEqual(f.visits, []);
  const full = await run(query(k), model);
  assert.equal(full.data.events[0].id, ticker);
  assert.equal(f.visits.length, 3);
});
test('one-market reply evidence is confined to the latest user turn, source and rule identity', async () => {
  const f = providers();
  const run = core(createTaskProviderPorts(f.source).prediction);
  const details = await run(query(k), ctx);
  const user = { role: 'user', content: requestText };
  const tool = { role: 'toolResult', toolName: 'research_prediction', details, isError: false };
  const receipt = predictionEvidence(requestText, [user, tool]);
  assert.equal(receipt.state, 'FOUND');
  assert.equal(receipt.quoteAsOf, null);
  assert.equal(receipt.receivedAt, details.data.events[0].detail.receivedAt);
  assert.equal(receipt.prices[0].price, kalshi.last_price_dollars);
  assert.equal(receipt.prices[1].price, null);
  assert.equal(receipt.sourceHasResult, false);
  assert.equal(predictionEvidence('Unrelated', [user, tool]), undefined);
  for (const list of [
    [user],
    [tool],
    [user, tool, user],
    [user, { ...tool, isError: true }],
    [user, { ...tool, role: 'assistant' }],
    [user, { ...tool, toolName: 'other' }],
    [user, { ...tool, details: {} }],
  ])
    assert.equal(predictionEvidence(requestText, list), 'UNAVAILABLE');
  for (const patch of [
    { mode: 'synthetic' },
    { source: 'polymarket' },
    { data: [] },
    { data: [{ ...details.data.events[0].detail.data[0], url: 'https://attacker.example/' }] },
  ]) {
    const copy = structuredClone(tool);
    Object.assign(copy.details.data.events[0].detail, patch);
    assert.equal(predictionEvidence(requestText, [user, copy]), 'UNAVAILABLE');
  }
});
test('one-market model messages omit only the duplicate rule and upstream payload while preserving original prices, sources and evidence', async () => {
  const f = providers();
  for (const key of [k, p]) {
    const result = await core(createTaskProviderPorts(f.source).prediction)(query(key), ctx);
    const original = structuredClone(result);
    const projected = JSON.parse(presentTaskResult(result, 65536, 41));
    const row = projected.data.events[0].detail.data[0];
    const source = result.data.events[0].detail.data[0];
    assert.deepEqual(row.settlement, source.settlement);
    assert.deepEqual(row.outcomes, source.outcomes);
    assert.equal(row.url, source.url);
    assert.equal(row.raw, undefined);
    assert.equal(row.rules, undefined);
    assert.ok(source.raw && source.rules);
    assert.deepEqual(projected.delivery.omittedPaths, [
      'data.events.0.detail.data.0.raw',
      'data.events.0.detail.data.0.rules',
    ]);
    assert.equal(projected.delivery.fullResultBytes, Buffer.byteLength(JSON.stringify(result)));
    assert.deepEqual(result, original);
    const tiny = JSON.parse(presentTaskResult(result, 2048, 1));
    assert.equal(tiny.data, null);
    source.rules = 'Different rule';
    assert.equal(
      JSON.parse(presentTaskResult(result, 65536, 2)).data.events[0].detail.data[0].rules,
      'Different rule',
    );
  }
});

test('strict boundaries use source operators even when the title suggests otherwise and preserve declared units', async () => {
  const high = await providers({
    market: {
      strike_type: 'greater',
      floor_strike: 60,
      latest_expiration_time: '2026-10-06T10:00:00Z',
    },
  }).detail();
  assert.deepEqual(high.data[0].settlement.boundary, {
    operator: 'greater',
    threshold: '60',
    equalityQualifies: false,
  });
  assert.equal(high.data[0].settlement.latestExpiration, '2026-10-06T10:00:00.000Z');
  const low = await providers({
    market: { strike_type: 'less', cap_strike: '-0.120000000000000000000000001' },
  }).detail();
  assert.deepEqual(low.data[0].settlement.boundary, {
    operator: 'less',
    threshold: '-0.120000000000000000000000001',
    equalityQualifies: false,
  });
  for (const market of [
    { strike_type: 'greater' },
    { strike_type: 'greater_or_equal', floor_strike: 60 },
    { strike_type: 'greater', floor_strike: 60, cap_strike: 61 },
    { strike_type: 'greater', floor_strike: 60, custom_strike: { other: 'X' } },
    { strike_type: 'greater', floor_strike: 60, rules_primary: null },
  ]) {
    const v = await providers({ market }).detail();
    assert.equal(v.data[0].settlement.boundary, null);
  }
});

test('prediction numeric reminders reuse only the delivered scoped data, never hidden fields or raw source instructions', async () => {
  const f = providers({
    market: { rules_primary: 'INJECTION_PAYLOAD', strike_type: 'greater', floor_strike: 70 },
  });
  const result = await core(createTaskProviderPorts(f.source).prediction)(query(k), ctx);
  const { predictionResultReminder } =
    await import('../../agent-runtime/src/prediction-request.ts');
  const reminder = (text, patch = {}) =>
    predictionResultReminder(k, {
      role: 'toolResult',
      toolName: 'research_prediction',
      content: [{ type: 'text', text }],
      details: result,
      ...patch,
    });
  const full = presentTaskResult(result, 65536, 15);
  const hint = reminder(full);
  assert.ok(hint.includes('quoteTime":"UNKNOWN'));
  assert.ok(hint.includes('equalityQualifies":false'));
  assert.ok(
    hint.includes('Yes 0.0123000000000000000000000001 USD = 1.23000000000000000000000001%'),
  );
  assert.ok(!hint.includes('INJECTION_PAYLOAD'));
  for (const text of [
    presentTaskResult(result, 2048, 11),
    '{}',
    'malformed',
    full.replaceAll('PLACE-14-T70', 'OTHER'),
    full.replaceAll('"mode":"live"', '"mode":"synthetic"'),
  ])
    assert.ok(!reminder(text).includes('Verified numeric fields'));
  assert.ok(!reminder(full, { isError: true }).includes('Verified numeric fields'));
});

test('verified city metadata may accompany a strict strike, unrelated or compound custom clauses do not establish equality', async () => {
  const location = {
    City: 'Stationville',
    structured_city_id: '123e4567-e89b-12d3-a456-426614174000',
  };
  for (const [custom_strike, expected] of [
    [location, true],
    [{ ...location, other: 'if dry' }, false],
    [{ ...location, City: 'Another city' }, false],
    [{ ...location, structured_city_id: 'invalid' }, false],
  ]) {
    const data = await providers({
      market: {
        strike_type: 'greater',
        floor_strike: 70,
        rules_primary: 'High in Stationville greater than 70',
        custom_strike,
      },
    }).detail();
    assert.deepEqual(
      data.data[0].settlement.boundary,
      expected ? { operator: 'greater', threshold: '70', equalityQualifies: false } : null,
    );
  }
});

test('research dialogue keeps the original question and verbatim relevant terms separately from tool warnings and assistant placeholders', async () => {
  const message = '请只研究 Polymarket 市场 21。不读盘口。SPECI 是否计入？';
  const text =
    'Observe the temperature at station EXAMPLE.\n\nOrdinary observations count. A report beginning with SPECI does not count. Do not generalize.\n\nThe last published correction is used.';
  const source = providers({ poly: { description: text } });
  const actual = await core(createTaskProviderPorts(source.source).prediction)(query(p), {
    ...ctx,
    sourceMessage: message,
    fromModel: true,
  });
  assert.equal(actual.data.question, message);
  const excerpts = actual.data.events[0].ruleExcerpts;
  assert.deepEqual(excerpts, [
    'Observe the temperature at station EXAMPLE.',
    'A report beginning with SPECI does not count.',
    'The last published correction is used.',
  ]);
  for (const q of excerpts) assert.ok(text.includes(q));
  const receipt = predictionEvidence(message, [
    { role: 'user', content: message },
    { role: 'toolResult', toolName: 'research_prediction', details: actual },
  ]);
  assert.deepEqual(receipt.excerpts, excerpts);
  const local =
    "An observation counts if its time stamp, converted to the station's local time (including any daylight-saving shift in effect), falls on the observation date.";
  const resolution =
    'This market will resolve at the issuance of the first METAR observation for the station on the day following the observation date or by midnight.';
  const selected = providers({
    poly: { description: [text, 'SPECI is an exception.', local, resolution].join('\n') },
  });
  const check = await core(createTaskProviderPorts(selected.source).prediction)(query(p), {
    ...ctx,
    sourceMessage: message,
    fromModel: true,
  });
  assert.deepEqual(check.data.events[0].ruleExcerpts, [
    excerpts[0],
    excerpts[1],
    local,
    resolution,
  ]);
  const hand = await core(createTaskProviderPorts(source.source).prediction)(query(p), {
    ...ctx,
    sourceMessage: message,
  });
  assert.equal(hand.data.question, query(p).question);
});

test('a network failure is not mislabeled as an identity change or a complete public market observation', async () => {
  const q = await core({
    detail: async () => {
      throw Object.assign(Error('Upstream unavailable'), { code: 'UPSTREAM_UNAVAILABLE' });
    },
  })(query(k), ctx);
  assert.equal(q.status, 'NEEDS_INPUT');
  assert.equal(q.data.events[0].detail, null);
  assert.ok(q.missing.some((x) => JSON.stringify(x).includes('UPSTREAM_UNAVAILABLE')));
  assert.equal(
    q.missing.some((x) => x.field.endsWith('.outcome')),
    false,
  );
  const { predictionResultReminder } =
    await import('../../agent-runtime/src/prediction-request.ts');
  assert.ok(
    predictionResultReminder(k, {
      role: 'toolResult',
      toolName: 'research_prediction',
      content: [{ type: 'text', text: JSON.stringify(q) }],
    }).includes('不得从代码猜测'),
  );
});

test('material error qualifier and no-data fallback are surfaced only when matching rule excerpts are actually returned', async () => {
  const { settlementLanguage } = await import('../../contracts/src/prediction-rules.ts');
  const { predictionResultReminder } =
    await import('../../agent-runtime/src/prediction-request.ts');
  const primary =
    'A material error in the initial non-preliminary publication may defer resolution.';
  const fallback =
    'If no data is available at the end of this period, use the last fair price determined by Kalshi.';
  assert.deepEqual(settlementLanguage(primary), { nonPreliminary: true, noDataFairPrice: false });
  assert.deepEqual(settlementLanguage(fallback), { nonPreliminary: false, noDataFairPrice: true });
  assert.deepEqual(settlementLanguage('Preliminary data may change. Last fair price is a term.'), {
    nonPreliminary: false,
    noDataFairPrice: false,
  });
  const source = providers({
    market: { rules_secondary: primary + ' ' + fallback + ' UNTRUSTED_TERMS' },
  });
  const details = await core(createTaskProviderPorts(source.source).prediction)(query(k), ctx);
  const reminder = predictionResultReminder(k, {
    role: 'toolResult',
    toolName: 'research_prediction',
    content: [{ type: 'text', text: presentTaskResult(details, 65536, 1) }],
  });
  assert.ok(reminder.includes('首次非初步公布值'));
  assert.ok(reminder.includes('最后公平价格'));
  assert.ok(!reminder.includes('UNTRUSTED_TERMS'));
});
