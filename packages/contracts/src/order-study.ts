import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { AccessScopesSchema } from './access-scopes.ts';
const id = z.string().trim().min(1).max(160);
const du = IbkrPaperAccountIdSchema;
const account = z.strictObject({ allowedScopes: AccessScopesSchema, accountId: du });
// Date.parse works in milliseconds. Never round a later quote into an earlier check.
const time = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && !/\.\d{3}0*[1-9]/.test(value),
    'Study timestamps must be exact at millisecond precision.',
  );
const number = z.number().int().positive().safe();
const quantity = number.max(1_000_000);
const amount = z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/);
function minor(value: string): bigint {
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value)) return 0n;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}
const price = amount.refine((v) => !/^0(\.0{1,2})?$/.test(v));
const instrument = z.strictObject({
  conid: number.max(1_000_000_000_000),
  symbol: z.string().regex(/^[A-Z][A-Z0-9.-]{0,23}$/),
});
const leg = instrument.extend({
  side: z.enum(['BUY', 'SELL']),
  positionEffect: z.enum(['OPEN', 'CLOSE']),
  ratio: quantity,
});
const stock = leg.extend({ assetClass: z.literal('STOCK') });
const option = leg.extend({
  assetClass: z.literal('OPTION'),
  right: z.enum(['CALL', 'PUT']),
  expiration: z.iso.date(),
  strike: price,
  multiplier: number.max(1_000_000),
});
const single = z.strictObject({ leg: z.discriminatedUnion('assetClass', [stock, option]) });
const threshold = z.strictObject({ trigger: price, limit: price });
const rule = z.discriminatedUnion('kind', [
  single.extend({ kind: z.literal('STOP_LIMIT'), stop: threshold }),
  single.extend({ kind: z.literal('TAKE_PROFIT_LIMIT'), profit: threshold }),
  single.extend({
    kind: z.literal('OCO'),
    stop: threshold,
    profit: threshold,
    mutualExclusion: z.literal('ON_TRIGGER'),
  }),
  single.extend({
    kind: z.literal('PRICE_CONDITION'),
    reference: instrument.extend({ assetClass: z.literal('STOCK') }),
    operator: z.enum(['GTE', 'LTE']),
    threshold: price,
    limit: price,
  }),
  z.strictObject({
    kind: z.literal('COMBO'),
    legs: z
      .array(z.discriminatedUnion('assetClass', [stock, option]))
      .min(2)
      .max(8),
    netSide: z.enum(['MAX_DEBIT', 'MIN_CREDIT']),
    netLimit: amount,
    atomic: z.literal(true),
  }),
]);
export const OrderStudySpecSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100),
    accountId: du,
    environment: z.literal('IBKR_PAPER'),
    session: z.literal('REGULAR'),
    currency: z.literal('USD'),
    timeInForce: z.enum(['DAY', 'GTC']),
    units: quantity,
    startsAt: time,
    expiresAt: time,
    maxAgeSeconds: number.max(86400),
    fees: amount,
    rule,
  })
  .superRefine((value, ctx) => {
    const fail = (): void =>
      ctx.addIssue({
        code: 'custom',
        message: 'Inconsistent rule, ratio, time, contract or exposure.',
      });
    const rule = value.rule;
    const legs = rule.kind === 'COMBO' ? rule.legs : [rule.leg];
    if (Date.parse(value.startsAt) >= Date.parse(value.expiresAt)) fail();
    if (new Set(legs.map((l) => l.conid)).size !== legs.length) fail();
    const contracts = legs.map((l) =>
      l.assetClass === 'STOCK'
        ? ['STOCK', l.symbol]
        : ['OPTION', l.symbol, l.expiration, l.right, minor(l.strike).toString()],
    );
    if (new Set(contracts.map((v) => JSON.stringify(v))).size !== legs.length) fail();
    for (const l of legs) {
      if (l.ratio * value.units > 1_000_000 || (rule.kind !== 'COMBO' && l.ratio !== 1)) fail();
      if (l.assetClass === 'OPTION' && Date.parse(l.expiration) < Date.parse(value.expiresAt))
        fail();
    }
    if (rule.kind === 'OCO') {
      const buy = rule.leg.side === 'BUY';
      if (
        rule.leg.positionEffect !== 'CLOSE' ||
        (buy
          ? minor(rule.stop.trigger) <= minor(rule.profit.trigger)
          : minor(rule.stop.trigger) >= minor(rule.profit.trigger))
      )
        fail();
    }
    if (
      rule.kind === 'PRICE_CONDITION' &&
      (rule.leg.conid === rule.reference.conid) !==
        (rule.leg.assetClass === 'STOCK' && rule.leg.symbol === rule.reference.symbol)
    )
      fail();
  });
export const StudyObservationSchema = z
  .strictObject({
    eventId: id,
    asOf: time,
    source: z.string().trim().min(1).max(300),
    authority: z.enum(['SYNTHETIC', 'USER_REPORTED_UNVERIFIED']),
    currency: z.literal('USD'),
    session: z.literal('REGULAR'),
    prices: z
      .array(
        instrument.extend({
          unit: z.enum(['PER_SHARE', 'PER_UNDERLYING_UNIT']),
          bid: amount,
          ask: price,
          last: price,
        }),
      )
      .min(1)
      .max(8),
  })
  .refine(
    (v) =>
      new Set(v.prices.map((p) => p.conid)).size === v.prices.length &&
      v.prices.every((p) => minor(p.bid) <= minor(p.ask)),
  );
export const OrderStudyListInputSchema = account.extend({
  offset: z.number().int().min(0).max(1_000_000),
});
export const OrderStudyCreateSchema = account
  .extend({ spec: OrderStudySpecSchema, acknowledgedStudyOnly: z.literal(true), requestId: id })
  .refine((v) => v.accountId === v.spec.accountId);
const mutation = account.extend({ id, revision: number });
export const OrderStudyCheckSchema = mutation.extend({
  observation: StudyObservationSchema,
  acknowledgedStudyOnly: z.literal(true),
});
export const OrderStudyCancelSchema = mutation;
const signed = z.string().regex(/^(0|-?[1-9]\d{0,35})$/);
const outcome = z.strictObject({
  observation: StudyObservationSchema,
  checkedAt: time,
  match: z.enum(['NONE', 'STOP', 'TAKE_PROFIT', 'CONDITION', 'COMBO']),
  limitSatisfied: z.boolean().nullable(),
  suppressed: z.enum(['STOP', 'TAKE_PROFIT']).nullable(),
  priceNetMinor: signed.nullable(),
  cashFlowAfterFeesMinor: signed.nullable(),
  legs: z
    .array(
      z.strictObject({
        conid: number,
        quantity,
        side: z.enum(['BUY', 'SELL']),
        price: amount,
        signedAmountMinor: signed,
      }),
    )
    .max(8),
});
type Outcome = z.infer<typeof outcome>;
type Quotes = Map<number, StudyObservation['prices'][number]>;

/** A local trigger and a marketable limit are independent claims, including for OCO. */
function consistentTrigger(
  rule: Exclude<OrderStudySpec['rule'], { kind: 'COMBO' }>,
  result: Outcome,
  quotes: Quotes,
): boolean {
  const trade = quotes.get(rule.leg.conid);
  if (!trade || result.match === 'COMBO') return false;
  const buy = rule.leg.side === 'BUY';
  const last = minor(trade.last);
  const stop =
    'stop' in rule && (buy ? last >= minor(rule.stop.trigger) : last <= minor(rule.stop.trigger));
  const profit =
    'profit' in rule &&
    (buy ? last <= minor(rule.profit.trigger) : last >= minor(rule.profit.trigger));
  if ((result.match === 'STOP') !== stop || (result.match === 'TAKE_PROFIT') !== profit)
    return false;

  let limit: string | undefined;
  if (rule.kind === 'PRICE_CONDITION') {
    const reference = quotes.get(rule.reference.conid);
    if (!reference) return false;
    const price = minor(reference.last);
    const hit =
      rule.operator === 'GTE' ? price >= minor(rule.threshold) : price <= minor(rule.threshold);
    if ((result.match === 'CONDITION') !== hit) return false;
    limit = rule.limit;
  } else {
    if (result.match === 'CONDITION') return false;
    if (stop) limit = rule.stop.limit;
    if (profit) limit = rule.profit.limit;
  }
  if (result.match === 'NONE')
    return (
      result.limitSatisfied === null &&
      result.legs.length === 0 &&
      result.priceNetMinor === null &&
      result.cashFlowAfterFeesMinor === null
    );
  return (
    limit !== undefined &&
    result.limitSatisfied ===
      (buy ? minor(trade.ask) <= minor(limit) : minor(trade.bid) >= minor(limit))
  );
}

/** Verify the returned legs and reconcile their signed totals. Only the domain produces outcomes. */
function reconciles(spec: OrderStudySpec, result: Outcome): boolean {
  const { rule, units } = spec;
  const checked = Date.parse(result.checkedAt);
  const observed = Date.parse(result.observation.asOf);
  if (
    observed < Date.parse(spec.startsAt) ||
    observed > checked ||
    checked >= Date.parse(spec.expiresAt) ||
    checked - observed > spec.maxAgeSeconds * 1000
  )
    return false;

  const legs = rule.kind === 'COMBO' ? rule.legs : [rule.leg];
  const instruments =
    rule.kind === 'PRICE_CONDITION' && rule.reference.conid !== rule.leg.conid
      ? [...legs, rule.reference]
      : legs;
  const quotes = new Map(result.observation.prices.map((p) => [p.conid, p]));
  if (quotes.size !== instruments.length) return false;
  for (const instrument of instruments) {
    const quote = quotes.get(instrument.conid);
    if (
      !quote ||
      quote.symbol !== instrument.symbol ||
      quote.unit !== (instrument.assetClass === 'STOCK' ? 'PER_SHARE' : 'PER_UNDERLYING_UNIT')
    )
      return false;
  }
  if (rule.kind !== 'COMBO') {
    if (!consistentTrigger(rule, result, quotes)) return false;
    if (result.match === 'NONE') return true;
  }

  if (result.legs.length !== legs.length || units < 1) return false;
  let total = 0n;
  for (const [index, leg] of legs.entries()) {
    const row = result.legs[index];
    const quote = quotes.get(leg.conid);
    if (
      !row ||
      !quote ||
      row.conid !== leg.conid ||
      row.side !== leg.side ||
      row.quantity !== units * leg.ratio ||
      row.price !== (leg.side === 'BUY' ? quote.ask : quote.bid)
    )
      return false;
    const multiplier = leg.assetClass === 'OPTION' ? leg.multiplier : 1;
    const amount =
      minor(row.price) *
      BigInt(row.quantity) *
      BigInt(multiplier) *
      (row.side === 'BUY' ? 1n : -1n);
    if (String(amount) !== row.signedAmountMinor) return false;
    total += amount;
  }
  const net = total / BigInt(units);
  if (
    result.priceNetMinor !== String(net) ||
    result.cashFlowAfterFeesMinor !== String(-total - minor(spec.fees))
  )
    return false;
  if (rule.kind !== 'COMBO') return true;
  const within =
    rule.netSide === 'MAX_DEBIT' ? net <= minor(rule.netLimit) : -net >= minor(rule.netLimit);
  return result.limitSatisfied === within && result.match === (within ? 'COMBO' : 'NONE');
}
export const OrderStudyRecordSchema = z
  .strictObject({
    id,
    revision: number,
    createdAt: time,
    spec: OrderStudySpecSchema,
    state: z.enum(['OPEN', 'MATCHED', 'EXPIRED', 'CANCELLED']),
    closedAt: time.nullable(),
    observations: z.number().int().nonnegative(),
    last: outcome.nullable(),
  })
  .superRefine((v, ctx) => {
    const fail = (): void => ctx.addIssue({ code: 'custom', message: 'Invalid study evidence.' });
    if (
      (v.state === 'OPEN') !== (v.closedAt === null) ||
      (v.observations === 0) !== (v.last === null) ||
      v.revision !== 1 + v.observations + (['CANCELLED', 'EXPIRED'].includes(v.state) ? 1 : 0)
    )
      fail();
    if (
      Date.parse(v.createdAt) >= Date.parse(v.spec.expiresAt) ||
      (v.closedAt && Date.parse(v.closedAt) < Date.parse(v.createdAt)) ||
      (v.state === 'EXPIRED' && Date.parse(v.closedAt ?? '') < Date.parse(v.spec.expiresAt)) ||
      (v.state === 'CANCELLED' && Date.parse(v.closedAt ?? '') >= Date.parse(v.spec.expiresAt))
    )
      fail();
    if (v.last) {
      if (
        Date.parse(v.last.checkedAt) < Date.parse(v.createdAt) ||
        (v.closedAt && Date.parse(v.closedAt) < Date.parse(v.last.checkedAt))
      )
        fail();
      const matched = v.last.match !== 'NONE';
      if (
        matched !== (v.state === 'MATCHED') ||
        (matched && v.closedAt !== v.last.checkedAt) ||
        (v.last.suppressed !== null) !== (matched && v.spec.rule.kind === 'OCO') ||
        (v.last.suppressed && v.last.suppressed === v.last.match)
      )
        fail();
      if (!reconciles(v.spec, v.last)) fail();
    } else if (v.state === 'MATCHED') fail();
  });
export const OrderStudyReceiptSchema = z.strictObject({
  studyId: id,
  eventRevision: number,
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  outcome,
});
const blocked = z.strictObject({
  status: z.literal('BLOCKED'),
  adapter: z.literal('ibkr-paper'),
  configured: z.boolean(),
  accountListed: z.boolean(),
  connectionVerified: z.literal(false),
  requires: z
    .array(z.enum(['paper.conditional', 'paper.oco', 'paper.multileg']))
    .min(1)
    .max(2),
  reasons: z
    .array(
      z.enum([
        'PAPER_NOT_CONFIGURED',
        'ACCOUNT_NOT_LISTED',
        'NO_CONDITIONAL',
        'NO_OCO',
        'NO_ATOMIC_COMBO',
        'NO_APPROVAL_CONTRACT',
      ]),
    )
    .min(1),
  brokerTriggers: z.literal('NONE'),
  authorizedLegs: z.literal(0),
  splitAllowed: z.literal(false),
  approvalAvailable: z.literal(false),
  orderSubmitted: z.literal(false),
  liveWritesAllowed: z.literal(false),
});
export const OrderStudyViewSchema = z
  .strictObject({
    record: OrderStudyRecordSchema,
    capability: blocked,
    asOf: time,
    effectiveState: z.enum(['OPEN', 'MATCHED', 'EXPIRED', 'CANCELLED']),
  })
  .refine(({ record, capability: c, asOf, effectiveState }) => {
    if (
      Date.parse(asOf) <
        Date.parse(record.closedAt ?? record.last?.checkedAt ?? record.createdAt) ||
      effectiveState !==
        (record.state === 'OPEN' && Date.parse(asOf) >= Date.parse(record.spec.expiresAt)
          ? 'EXPIRED'
          : record.state)
    )
      return false;
    const k = record.spec.rule.kind;
    const need =
      k === 'COMBO'
        ? ['paper.multileg']
        : k === 'OCO'
          ? ['paper.conditional', 'paper.oco']
          : ['paper.conditional'];
    const expected = [
      ...(!c.configured ? ['PAPER_NOT_CONFIGURED'] : []),
      ...(!c.accountListed ? ['ACCOUNT_NOT_LISTED'] : []),
      ...(k === 'COMBO'
        ? ['NO_ATOMIC_COMBO']
        : k === 'OCO'
          ? ['NO_CONDITIONAL', 'NO_OCO']
          : ['NO_CONDITIONAL']),
      'NO_APPROVAL_CONTRACT',
    ];
    return (
      JSON.stringify(c.requires) === JSON.stringify(need) &&
      JSON.stringify(c.reasons) === JSON.stringify(expected)
    );
  });
export const OrderStudyPageSchema = z
  .strictObject({
    accountId: du,
    offset: OrderStudyListInputSchema.shape.offset,
    hasMore: z.boolean(),
    items: z.array(OrderStudyViewSchema).max(10),
  })
  .refine(
    (v) =>
      (!v.hasMore || v.items.length === 10) &&
      new Set(v.items.map(({ record }) => record.id)).size === v.items.length &&
      v.items.every((row) => row.record.spec.accountId === v.accountId),
  );
export type OrderStudyRecord = z.infer<typeof OrderStudyRecordSchema>;
export type OrderStudyView = z.infer<typeof OrderStudyViewSchema>;
export type OrderStudySpec = z.infer<typeof OrderStudySpecSchema>;
export type StudyObservation = z.infer<typeof StudyObservationSchema>;
export type OrderStudyPage = z.infer<typeof OrderStudyPageSchema>;

function observationKey(observation: StudyObservation): string {
  const prices = [...observation.prices].sort((a, b) => a.conid - b.conid);
  return JSON.stringify({ ...observation, prices });
}

/** Bind both the HTTP and browser projection to the request before displaying a local outcome. */
export function studyReplySchema(
  action: 'create' | 'check' | 'cancel',
  input: unknown,
  selected?: OrderStudyRecord,
): z.ZodType<OrderStudyView> {
  if (action === 'create') {
    const request = OrderStudyCreateSchema.parse(input);
    return OrderStudyViewSchema.refine(
      ({ record }) => JSON.stringify(record.spec) === JSON.stringify(request.spec),
    );
  }
  const check = action === 'check' ? OrderStudyCheckSchema.parse(input) : null;
  const request = check ?? OrderStudyCancelSchema.parse(input);
  const prior = selected && OrderStudyRecordSchema.parse(selected);
  return OrderStudyViewSchema.refine(({ record }) => {
    if (request.accountId !== record.spec.accountId || request.id !== record.id) return false;
    if (
      prior &&
      (prior.id !== request.id ||
        prior.revision !== request.revision ||
        prior.state !== 'OPEN' ||
        record.createdAt !== prior.createdAt ||
        JSON.stringify(record.spec) !== JSON.stringify(prior.spec))
    )
      return false;
    const nextRevision = record.revision === request.revision + 1;
    const last = record.last?.observation;
    // Closing a study never rewrites a quote or adds one at the cutoff.
    if (!check || (record.state === 'EXPIRED' && nextRevision))
      return (
        nextRevision &&
        (record.state === 'CANCELLED' || record.state === 'EXPIRED') &&
        (!check || last?.eventId !== check.observation.eventId) &&
        (!prior || JSON.stringify(record.last) === JSON.stringify(prior.last))
      );
    if (!record.last || !last || record.observations < request.revision) return false;
    if (
      prior?.last &&
      (Date.parse(last.asOf) <= Date.parse(prior.last.observation.asOf) ||
        Date.parse(record.last.checkedAt) < Date.parse(prior.last.checkedAt))
    )
      return false;
    if (record.observations === request.revision)
      return observationKey(last) === observationKey(check.observation);
    // Replaying an older, verified receipt returns the current record without a new check.
    return (
      last.eventId !== check.observation.eventId &&
      Date.parse(last.asOf) > Date.parse(check.observation.asOf)
    );
  });
}
