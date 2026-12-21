import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OrderStudyRecordSchema,
  OrderStudyViewSchema,
  OrderStudyPageSchema,
} from '../../contracts/src/order-study.ts';
import { studyOutcome } from '../../domain/src/order-study.ts';
import {
  study,
  event,
  instant,
  iso,
  leg,
  option,
  oco,
  combo,
  cross,
  quote,
  optionQuote,
  refQuote,
} from './order-study-fixture.js';

function sample(
  rule,
  prices = rule.kind === 'COMBO' ? [quote, optionQuote] : [quote],
  overrides = {},
) {
  const spec = study(rule, overrides).spec;
  const group = rule.kind === 'COMBO';
  const paired = rule.kind === 'OCO';
  const observation = event({ record: { id: 'example', revision: 1 } }, prices).observation;
  const last = { observation, checkedAt: iso(), ...studyOutcome(spec, observation, instant) };
  const state = last.match === 'NONE' ? 'OPEN' : 'MATCHED';
  return structuredClone({
    record: {
      id: 'example',
      revision: 2,
      spec,
      createdAt: iso(-10),
      state,
      closedAt: state === 'OPEN' ? null : iso(),
      observations: 1,
      last,
    },
    asOf: iso(),
    effectiveState: state,
    capability: {
      status: 'BLOCKED',
      adapter: 'ibkr-paper',
      configured: false,
      accountListed: false,
      connectionVerified: false,
      requires: group
        ? ['paper.multileg']
        : ['paper.conditional', ...(paired ? ['paper.oco'] : [])],
      reasons: [
        'PAPER_NOT_CONFIGURED',
        'ACCOUNT_NOT_LISTED',
        ...(group ? ['NO_ATOMIC_COMBO'] : ['NO_CONDITIONAL']),
        ...(paired ? ['NO_OCO'] : []),
        'NO_APPROVAL_CONTRACT',
      ],
      brokerTriggers: 'NONE',
      authorizedLegs: 0,
      splitAllowed: false,
      approvalAvailable: false,
      orderSubmitted: false,
      liveWritesAllowed: false,
    },
  });
}
const page = (view) => ({
  items: [view],
  accountId: view.record.spec.accountId,
  offset: 0,
  hasMore: false,
});
function valid(view) {
  return OrderStudyViewSchema.safeParse(view).success;
}
function rejectsChange(view, change) {
  assert.ok(valid(view));
  const altered = structuredClone(view);
  change(altered.record, altered.record.last);
  assert.equal(valid(altered), false, 'Accepted contradictory synthetic results');
  assert.equal(OrderStudyRecordSchema.safeParse(altered.record).success, false);
  assert.equal(OrderStudyPageSchema.safeParse(page(altered)).success, false);
}
test('Synthetic OCO and combo outcomes are valid for their exact rules', () => {
  for (const rule of [oco, combo]) {
    const v = sample(rule);
    assert.ok(valid(v));
    assert.equal(v.capability.status, 'BLOCKED');
    assert.equal(v.capability.orderSubmitted, false);
    assert.equal(v.record.last.match, rule === oco ? 'STOP' : 'COMBO');
    assert.equal(v.record.last.cashFlowAfterFeesMinor, rule === oco ? '19875' : '-20125');
    assert.ok(OrderStudyPageSchema.safeParse(page(v)).success);
  }
});
test('No native approval or split is accepted for these observations', () => {
  for (const changed of [
    { orderSubmitted: true },
    { splitAllowed: true },
    { approvalAvailable: true },
    { brokerTriggers: 'ON_TRIGGER' },
    { authorizedLegs: 1 },
    { liveWritesAllowed: true },
  ]) {
    const v = sample(combo);
    Object.assign(v.capability, changed);
    assert.equal(valid(v), false);
  }
});
for (const [name, rule, edit] of [
  [
    'OCO cannot report COMBO',
    oco,
    (r) => {
      r.last.match = 'COMBO';
    },
  ],
  [
    'combo cannot report STOP',
    combo,
    (r) => {
      r.last.match = 'STOP';
    },
  ],
  [
    'a listed leg cannot be duplicated instead of the other leg',
    combo,
    (r) => {
      r.last.legs[1] = { ...r.last.legs[0] };
    },
  ],
  [
    'quantity must equal units times leg ratio',
    combo,
    (r) => {
      r.last.legs[0].quantity += 1;
    },
  ],
  [
    'the signed per-unit cash flow must reconcile after fees',
    combo,
    (r) => {
      r.last.cashFlowAfterFeesMinor = '-20124';
    },
  ],
  [
    'a missing quote cannot establish a combo',
    combo,
    (r) => {
      r.last.observation.prices.pop();
    },
  ],
  [
    'a price observed after evaluation cannot establish a hit',
    oco,
    (r) => {
      r.last.observation.asOf = iso(1);
    },
  ],
  [
    'a bid meeting the limit cannot be reported as outside the limit',
    oco,
    (r) => {
      r.last.limitSatisfied = false;
    },
  ],
  [
    'a matching sale cannot use the wrong direction',
    oco,
    (r) => {
      r.last.legs[0].side = 'BUY';
    },
  ],
]) {
  test(name, () => rejectsChange(sample(rule), edit));
}
test('asOf cannot precede the observation and creation', () => {
  const view = sample(oco);
  view.asOf = iso(-100);
  assert.equal(valid(view), false, 'asOf precedes creation and match');
});

test('a quote is valid at the age limit, after the rule starts and only before expiry', () => {
  const v = sample(oco);
  v.record.last.observation.asOf = iso(-300000);
  assert.ok(valid(v));
  rejectsChange(v, (_, last) => {
    last.observation.asOf = iso(-300001);
  });
  rejectsChange(v, (r) => {
    r.spec.startsAt = iso(-299999);
  });
  rejectsChange(v, (r) => {
    r.spec.expiresAt = iso();
  });
  rejectsChange(v, (_, last) => {
    last.observation.asOf = '2026-12-12T00:00:00.0001Z';
  });
  v.asOf = iso(-1);
  assert.equal(valid(v), false);
  const cancelled = sample(oco, [{ ...quote, last: '100' }]);
  Object.assign(cancelled.record, { revision: 3, state: 'CANCELLED', closedAt: iso(1) });
  cancelled.effectiveState = 'CANCELLED';
  assert.equal(valid(cancelled), false);
  cancelled.asOf = iso(1);
  assert.ok(valid(cancelled));
});

test('OCO uses last for exclusion even when the quote gaps beyond the chosen limit', () => {
  const v = sample(oco, [{ ...quote, last: '110', bid: '110.99', ask: '111' }]);
  assert.equal(v.record.last.match, 'TAKE_PROFIT');
  assert.equal(v.record.last.suppressed, 'STOP');
  assert.equal(v.record.last.limitSatisfied, false);
  rejectsChange(v, (_, last) => {
    last.limitSatisfied = true;
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].last = '109.99';
  });
  rejectsChange(v, (_, last) => {
    Object.assign(last, { match: 'STOP', suppressed: 'TAKE_PROFIT' });
  });
  const below = sample(oco, [{ ...quote, last: '99' }]);
  rejectsChange(below, (_, last) => {
    last.observation.prices[0].last = '90';
  });
  rejectsChange(below, (_, last) => {
    last.priceNetMinor = '0';
  });
  rejectsChange(below, (_, last) => {
    last.cashFlowAfterFeesMinor = '-125';
  });
});
test('the reference controls a price condition, the traded contract sets the limit and cash flow', () => {
  const v = sample(cross, [refQuote, quote]);
  assert.equal(v.record.last.match, 'CONDITION');
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].last = '14.99';
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].symbol = 'TEST';
  });
  rejectsChange(v, (_, last) => {
    last.legs[0].conid = refQuote.conid;
  });
  rejectsChange(v, (r) => {
    r.spec.rule.limit = '100.01';
  });
  const pending = sample({ ...cross, operator: 'LTE', threshold: '14.99' }, [quote, refQuote]);
  assert.equal(pending.record.state, 'OPEN');
  rejectsChange(pending, (_, last) => {
    last.observation.prices.pop();
  });
  rejectsChange(pending, (_, last) => {
    last.observation.prices[1].last = '14.99';
  });
  const same = sample({
    ...cross,
    reference: { symbol: leg.symbol, conid: leg.conid, assetClass: 'STOCK' },
  });
  rejectsChange(same, (_, last) => {
    last.observation.prices.push(refQuote);
  });
});
test('a single stop or profit must use its own branch, side, limit and multiplier', () => {
  const buy = { ...option, ratio: 1, multiplier: 10 };
  const stop = sample({ kind: 'STOP_LIMIT', leg: buy, stop: { trigger: '2', limit: '2' } }, [
    { ...optionQuote, bid: '1.99' },
  ]);
  assert.equal(stop.record.last.cashFlowAfterFeesMinor, '-4125');
  rejectsChange(stop, (_, last) => {
    last.match = 'TAKE_PROFIT';
  });
  rejectsChange(stop, (r) => {
    r.spec.rule.stop.trigger = '2.01';
  });
  rejectsChange(stop, (_, last) => {
    last.legs[0].price = '1.99';
  });
  rejectsChange(stop, (r) => {
    r.spec.rule.leg.multiplier = 100;
  });
  const profit = sample(
    { kind: 'TAKE_PROFIT_LIMIT', leg: buy, profit: { trigger: '2', limit: '1.99' } },
    [optionQuote],
  );
  assert.equal(profit.record.last.limitSatisfied, false);
  rejectsChange(profit, (_, last) => {
    last.match = 'STOP';
  });
  rejectsChange(profit, (_, last) => {
    last.limitSatisfied = true;
  });
});
test('a combo binds the same set of quotes to the declared leg order, units, multiplier and amounts', () => {
  const v = sample(combo, [optionQuote, quote]);
  rejectsChange(v, (_, last) => {
    last.legs.reverse();
  });
  rejectsChange(v, (_, last) => {
    last.legs[1].signedAmountMinor = '80001';
  });
  rejectsChange(v, (_, last) => {
    last.priceNetMinor = '20000';
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].unit = 'PER_SHARE';
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].conid = 12;
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices.push(refQuote);
  });
  rejectsChange(v, (r) => {
    r.spec.fees = '1.26';
  });
  rejectsChange(v, (r) => {
    r.spec.rule.netLimit = '99.99';
  });
  const credit = sample({ ...combo, netSide: 'MIN_CREDIT', netLimit: '100.01' }, [
    quote,
    { ...optionQuote, bid: '0.99', ask: '1' },
  ]);
  assert.equal(credit.record.state, 'OPEN');
  assert.equal(credit.record.last.priceNetMinor, '-10000');
  rejectsChange(credit, (r) => {
    r.spec.rule.netLimit = '100';
  });
  rejectsChange(credit, (_, last) => {
    last.priceNetMinor = null;
  });
});
test('fixed-point evidence remains exact beyond safe integer cents and safeParse rejects malformed fields', () => {
  const v = sample(
    { ...combo, legs: [leg, { ...option, ratio: 1, multiplier: 1000000 }] },
    [quote, { ...optionQuote, ask: '9999999999.99' }],
    { units: 1000000 },
  );
  assert.equal(v.record.last.legs[1].signedAmountMinor, '999999999999000000000000');
  rejectsChange(v, (_, last) => {
    last.legs[1].signedAmountMinor = '999999999999000000000001';
  });
  rejectsChange(v, (_, last) => {
    last.legs[1].signedAmountMinor = 'invalid';
  });
  rejectsChange(v, (r) => {
    r.spec.units = 0;
  });
  rejectsChange(v, (_, last) => {
    last.priceNetMinor = '1.00';
  });
  rejectsChange(v, (_, last) => {
    last.observation.prices[0].bid = '1e8';
  });
});
test('a study page cannot present a duplicate revision as another rule', () => {
  const v = sample(combo);
  assert.ok(OrderStudyPageSchema.safeParse(page(v)).success);
  assert.equal(OrderStudyPageSchema.safeParse({ ...page(v), items: [v, v] }).success, false);
  assert.equal(OrderStudyPageSchema.safeParse({ ...page(v), hasMore: true }).success, false);
  assert.equal(OrderStudyPageSchema.safeParse({ ...page(v), offset: 1000001 }).success, false);
});
