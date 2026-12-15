import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { AccessScopesSchema } from './access-scopes.ts';
const id = z.string().trim().min(1).max(160);
const du = IbkrPaperAccountIdSchema;
const account = z.strictObject({ allowedScopes: AccessScopesSchema, accountId: du });
const time = z.iso.datetime({ offset: true });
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
      if (v.spec.rule.kind === 'COMBO') {
        if (
          v.last.legs.length !== v.spec.rule.legs.length ||
          v.last.limitSatisfied !== matched ||
          v.last.priceNetMinor === null ||
          v.last.cashFlowAfterFeesMinor === null
        )
          fail();
      } else if (
        v.last.legs.length !== (matched ? 1 : 0) ||
        matched !== (v.last.limitSatisfied !== null)
      )
        fail();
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
    offset: z.number().int().nonnegative(),
    hasMore: z.boolean(),
    items: z.array(OrderStudyViewSchema).max(10),
  })
  .refine((v) => v.items.every((row) => row.record.spec.accountId === v.accountId));
export type OrderStudyRecord = z.infer<typeof OrderStudyRecordSchema>;
export type OrderStudyView = z.infer<typeof OrderStudyViewSchema>;
export type OrderStudySpec = z.infer<typeof OrderStudySpecSchema>;
export type StudyObservation = z.infer<typeof StudyObservationSchema>;
export type OrderStudyPage = z.infer<typeof OrderStudyPageSchema>;
