import { z } from 'zod';
import { ApiScopesSchema } from './api.ts';
import { PaperAccountSchema, PaperReplyIdSchema, ClientOrderIdSchema } from './ibkr-paper.ts';
import {
  FxTargetSchema,
  FxDebitSchema,
  FxMinorSchema,
  ConversionLimitSchema,
} from './conversion-policy.ts';
const stamp = z.iso.datetime();
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const revision = z.number().int().nonnegative().safe();
const bound = z.strictObject({
  accountId: PaperAccountSchema,
  selectionRevision: z.number().int().positive().safe(),
});
export const ConversionRequestSchema = bound.extend({ allowedScopes: ApiScopesSchema });
const current = ConversionRequestSchema.extend({ revision });
const fxRef = z.string().regex(/^[1-9]\d{0,29}$/);
export const ConversionReviewRequestSchema = z.discriminatedUnion('action', [
  current.extend({
    action: z.literal('CONVERT'),
    source: z.literal('USD'),
    target: FxTargetSchema,
    debitMinor: FxDebitSchema,
  }),
  current.extend({
    action: z.enum(['ACCEPT', 'DECLINE', 'CANCEL']),
    conversionId: z.string().uuid(),
  }),
]);
export const ConversionReleaseSchema = bound.extend({ revision, challengeId: digest });
export const ConversionReleasedSchema = bound.extend({ revision, released: z.literal(true) });
export const ConversionConfirmSchema = current.extend({
  challengeId: digest,
  humanConfirmed: z.literal(true),
  acknowledgeMarket: z.literal(true),
});
export const ConversionLookupSchema = current.extend({ conversionId: z.string().uuid() });
export const ConversionTermsSchema = z.strictObject({
  accountId: PaperAccountSchema,
  source: z.literal('USD'),
  target: FxTargetSchema,
  debitMinor: FxDebitSchema,
});
const cash = z.string().regex(/^(?:0|[1-9]\d{0,21})$/);
const money = z.string().regex(/^\d{1,13}(?:\.\d{1,10})?$/);
export const FxRateSchema = money.refine((x) => Number(x) > 0);
const notice = z.string().trim().min(1).max(4000);
const notices = z.array(notice).max(10);
export const FxInstrumentSchema = ConversionTermsSchema.extend({
  conid: z.number().int().positive().safe(),
  pair: z.string().regex(/^(EUR|GBP|AUD|NZD)\.USD$/),
}).refine((v) => v.pair === v.target + '.USD');
export const ConversionEstimateSchema = z
  .strictObject({
    instrument: FxInstrumentSchema,
    settledMinor: cash,
    cashMinor: cash,
    availableMinor: cash,
    feeMinor: FxMinorSchema,
    feeWarning: notice.nullable(),
    bid: FxRateSchema,
    ask: FxRateSchema,
    availability: z.string().regex(/^R[pP]?B?$/),
    ledgerAt: stamp,
    summaryAt: stamp,
    quoteAt: stamp,
    checkedAt: stamp,
    workingOrders: z.literal(0),
    isPaper: z.literal(true),
    source: z.literal('IBKR_PAPER'),
  })
  .refine((v) => Number(v.bid) <= Number(v.ask));
export const ConversionBasisSchema = z
  .strictObject({
    estimate: ConversionEstimateSchema,
    limit: ConversionLimitSchema,
    estimatedCreditMinor: cash,
    requiredMinor: cash,
    prior24hMinor: cash,
    remaining24hMinor: cash,
    marketOrder: z.literal(true),
    creditGuaranteed: z.literal(false),
    cashTransfer: z.literal(false),
  })
  .refine((v) => {
    const { estimate: e, limit: l } = v;
    const amounts = [
      e.instrument.debitMinor,
      e.feeMinor,
      l.feeReserveMinor,
      l.keepCashMinor,
      l.maxDailyDebitMinor,
      e.settledMinor,
      e.cashMinor,
      e.availableMinor,
      v.prior24hMinor,
    ];
    if (!amounts.every((s) => /^\d{1,22}$/.test(s)) || !/^\d{1,13}(?:\.\d{1,10})?$/.test(e.ask))
      return false;
    const [whole = '', fraction = ''] = e.ask.split('.');
    const rate = BigInt(whole + fraction);
    const raw = BigInt(e.instrument.debitMinor);
    const required = raw + BigInt(l.feeReserveMinor) + BigInt(l.keepCashMinor);
    const free =
      BigInt(l.maxDailyDebitMinor) - BigInt(v.prior24hMinor) - raw - BigInt(l.feeReserveMinor);
    return (
      e.instrument.accountId === l.accountId &&
      l.targets.includes(e.instrument.target) &&
      rate > 0n &&
      v.estimatedCreditMinor !== '0' &&
      String((raw * 10n ** BigInt(fraction.length)) / rate) === v.estimatedCreditMinor &&
      BigInt(e.feeMinor) <= BigInt(l.feeReserveMinor) &&
      String(required) === v.requiredMinor &&
      String(free) === v.remaining24hMinor &&
      [e.cashMinor, e.settledMinor, e.availableMinor].every((s) => BigInt(s) >= required)
    );
  });
export const ConversionObservationSchema = z.strictObject({
  accountId: PaperAccountSchema,
  clientOrderId: ClientOrderIdSchema,
  orderId: fxRef,
  conid: z.number().int().positive().safe(),
  pair: z.string().regex(/^(EUR|GBP|AUD|NZD)\.USD$/),
  observedAt: stamp,
  filled: money,
  remaining: money,
  total: money,
  average: FxRateSchema.nullable(),
  status: z.enum([
    'PreSubmitted',
    'Submitted',
    'PendingSubmit',
    'PartiallyFilled',
    'Filled',
    'Cancelled',
    'Canceled',
    'PendingCancel',
    'Expired',
    'Rejected',
  ]),
});
// A cancellation review must describe the same open order that supplied the displayed quantity.
function cancellable(
  observation: ConversionObservation | null,
  instrument: FxInstrument,
  orderId: string | null,
  clientOrderId: string,
): boolean {
  const o = observation;
  if (
    !o ||
    o.orderId !== orderId ||
    o.clientOrderId !== clientOrderId ||
    o.accountId !== instrument.accountId ||
    o.pair !== instrument.pair ||
    o.conid !== instrument.conid ||
    !['Submitted', 'PreSubmitted', 'PendingSubmit', 'PartiallyFilled'].includes(o.status) ||
    ![o.filled, o.remaining, o.total].every((v) => money.safeParse(v).success)
  )
    return false;
  const units = (value: string): bigint => {
    const [whole = '0', fraction = ''] = value.split('.');
    return BigInt(whole + fraction.padEnd(10, '0'));
  };
  const filled = units(o.filled);
  const remaining = units(o.remaining);
  return (
    remaining > 0n &&
    filled + remaining === units(o.total) &&
    (o.status !== 'PartiallyFilled' || filled > 0n)
  );
}
export const ConversionActionSchema = z.enum(['CONVERT', 'ACCEPT', 'DECLINE', 'CANCEL']);
export const ConversionStageSchema = z.enum([
  'SUBMITTING',
  'UNKNOWN',
  'AWAITING_REPLY',
  'ACKNOWLEDGED',
  'WORKING',
  'PARTIAL',
  'CANCEL_PENDING',
  'CANCELLED',
  'FILLED',
  'EXPIRED',
  'DECLINED',
  'REJECTED',
  'ABORTED',
]);
export const ConversionRecordSchema = z
  .strictObject({
    conversionId: z.string().uuid(),
    clientOrderId: ClientOrderIdSchema,
    orderId: fxRef.nullable(),
    startedAt: stamp,
    updatedAt: stamp,
    action: ConversionActionSchema,
    stage: ConversionStageSchema,
    basis: ConversionBasisSchema,
    observation: ConversionObservationSchema.nullable(),
    warnings: notices,
    brokerStatus: z.string().min(1).max(100).nullable(),
    settled: z.literal(false),
  })
  .refine((x) => {
    const obj = x.observation;
    const i = x.basis.estimate.instrument;
    return (
      Date.parse(x.updatedAt) >= Date.parse(x.startedAt) &&
      (x.stage !== 'AWAITING_REPLY' || (x.warnings.length > 0 && x.orderId === null)) &&
      (!['FILLED', 'WORKING', 'PARTIAL', 'CANCELLED', 'EXPIRED'].includes(x.stage) || !!obj) &&
      (!obj ||
        (obj.accountId === i.accountId &&
          obj.conid === i.conid &&
          obj.pair === i.pair &&
          obj.clientOrderId === x.clientOrderId &&
          obj.orderId === x.orderId &&
          Date.parse(obj.observedAt) >= Date.parse(x.startedAt) &&
          Date.parse(obj.observedAt) <= Date.parse(x.updatedAt))) &&
      (x.stage !== 'FILLED' || obj?.status === 'Filled')
    );
  });
export const ConversionChallengeSchema = bound
  .extend({
    environment: z.literal('PAPER'),
    revision,
    action: ConversionActionSchema,
    challengeId: digest,
    expiresAt: stamp,
    conversionId: z.string().uuid(),
    clientOrderId: ClientOrderIdSchema,
    orderId: fxRef.nullable(),
    basis: ConversionBasisSchema,
    warnings: notices,
    observation: ConversionObservationSchema.nullable(),
  })
  .refine(
    (x) =>
      x.accountId === x.basis.estimate.instrument.accountId &&
      (x.action === 'CANCEL'
        ? cancellable(x.observation, x.basis.estimate.instrument, x.orderId, x.clientOrderId)
        : x.orderId === null && x.observation === null) &&
      (x.action === 'ACCEPT' || x.action === 'DECLINE') === x.warnings.length > 0,
  );
export const ConversionStatusSchema = bound
  .extend({
    environment: z.literal('PAPER'),
    revision,
    limit: ConversionLimitSchema.nullable(),
    issue: z
      .enum([
        'DISABLED',
        'BUSY',
        'UNCERTAIN',
        'WARNING',
        'EXPIRED',
        'ALLOCATED',
        'LIMIT',
        'CLOCK',
        'CONNECTION_CHANGED',
      ])
      .nullable(),
    prior24hMinor: cash,
    canConvert: z.boolean(),
    canAccept: z.boolean(),
    canDecline: z.boolean(),
    canCancel: z.boolean(),
    canQuery: z.boolean(),
    latest: ConversionRecordSchema.nullable(),
    recent: z
      .array(
        z.strictObject({
          conversionId: z.string().uuid(),
          target: FxTargetSchema,
          debitMinor: FxDebitSchema,
          stage: ConversionStageSchema,
          updatedAt: stamp,
        }),
      )
      .max(12),
  })
  .refine(
    (x) =>
      (!x.limit || x.limit.accountId === x.accountId) &&
      (!x.latest || x.latest.basis.estimate.instrument.accountId === x.accountId) &&
      (!x.canConvert ||
        (!x.issue && !!x.limit && !x.canQuery && !x.canDecline && !x.canAccept && !x.canCancel)) &&
      (!x.canAccept || x.canDecline) &&
      (!x.canDecline || x.latest?.stage === 'AWAITING_REPLY') &&
      (!x.canCancel ||
        (x.canQuery &&
          !!x.latest &&
          ['WORKING', 'PARTIAL'].includes(x.latest.stage) &&
          cancellable(
            x.latest.observation,
            x.latest.basis.estimate.instrument,
            x.latest.orderId,
            x.latest.clientOrderId,
          ))),
  );
export const ConversionEntrySchema = z
  .strictObject({
    accountId: PaperAccountSchema,
    revision: z.number().positive().int().safe(),
    record: ConversionRecordSchema,
    previousHash: digest.nullable(),
    gatewayKey: digest,
    replyId: PaperReplyIdSchema.nullable(),
    hash: digest,
  })
  .refine(
    (v) =>
      v.record.basis.estimate.instrument.accountId === v.accountId &&
      (v.revision === 1) === (v.previousHash === null) &&
      (v.record.stage === 'AWAITING_REPLY') === (v.replyId !== null),
  );
export type ConversionTerms = z.infer<typeof ConversionTermsSchema>;
export type FxInstrument = z.infer<typeof FxInstrumentSchema>;
export type ConversionEstimate = z.infer<typeof ConversionEstimateSchema>;
export type ConversionObservation = z.infer<typeof ConversionObservationSchema>;
export type ConversionBasis = z.infer<typeof ConversionBasisSchema>;
export type ConversionAction = z.infer<typeof ConversionActionSchema>;
export type ConversionStage = z.infer<typeof ConversionStageSchema>;
export type ConversionRecord = z.infer<typeof ConversionRecordSchema>;
export type ConversionEntry = z.infer<typeof ConversionEntrySchema>;
export type ConversionRequest = z.infer<typeof ConversionRequestSchema>;
export type ConversionReviewRequest = z.infer<typeof ConversionReviewRequestSchema>;
export type ConversionStatus = z.infer<typeof ConversionStatusSchema>;
export type ConversionChallenge = z.infer<typeof ConversionChallengeSchema>;
