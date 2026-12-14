import { z } from 'zod';
import { WheelDeltaReportSchema } from './wheel-delta.ts';
import { WheelBriefCollateralSchema } from './wheel-collateral.ts';
const amount = z.string().regex(/^-?\d{1,14}(?:\.\d{1,8})?$/);
const optionalAmount = amount.nullable();
const identity = z.string().min(1).max(160);
export const WheelBriefSchema = z
  .strictObject({
    accountId: identity,
    snapshotId: identity,
    ledgerRevision: z.number().int().nonnegative().nullable(),
    ledgerAsOf: z.null(),
    source: z.string().nullable(),
    asOf: z.string().nullable(),
    receivedAt: z.string().nullable(),
    holdings: z.array(
      z.strictObject({
        symbol: identity,
        currency: identity,
        collateral: WheelBriefCollateralSchema.optional(),
        delta: WheelDeltaReportSchema.extend({ basis: z.literal('SNAPSHOT') }).optional(),
        deltaScenario: WheelDeltaReportSchema.extend({ basis: z.literal('SCENARIO') }).optional(),
        nominalCost: optionalAmount,
        netPremium: optionalAmount,
        shares: optionalAmount,
        actualCostPerShare: optionalAmount,
        brokerShares: optionalAmount,
        brokerCostBasis: optionalAmount,
        brokerCostUnit: z.string().nullable(),
        coveredShares: optionalAmount,
        otherReservedShares: optionalAmount,
        availableShares: optionalAmount,
        shortPutCashObligation: optionalAmount,
        missing: z.array(z.string()),
      }),
    ),
    shortOptions: z.array(
      z.strictObject({
        instrumentId: identity,
        symbol: z.string().nullable(),
        underlyingSymbol: z.string().nullable(),
        currency: z.string().nullable(),
        right: z.enum(['CALL', 'PUT']).nullable(),
        contracts: optionalAmount,
        multiplier: optionalAmount,
        strike: optionalAmount,
        expiration: z.string().nullable(),
        standardDeliverableVerified: z.boolean(),
        missing: z.array(z.string()),
      }),
    ),
    missing: z.array(z.string()),
    tradingAuthority: z.literal(false),
  })
  .refine(
    (brief) =>
      brief.holdings.every((row) =>
        [row.delta, row.deltaScenario].every(
          (delta) =>
            !delta ||
            (delta.accountId === brief.accountId &&
              delta.snapshotId === brief.snapshotId &&
              delta.symbol === row.symbol &&
              delta.currency === row.currency &&
              delta.asOf === brief.asOf &&
              delta.source === brief.source &&
              (delta.netDelta === null
                ? delta.issues.length > 0 && delta.optionDelta === null
                : !delta.issues.length &&
                  delta.stockShares !== null &&
                  delta.optionDelta !== null &&
                  delta.legs.every((leg) => leg.shareDelta !== null))),
        ),
      ),
    'Delta must belong to the displayed account, snapshot and holding',
  );
export type WheelBrief = z.infer<typeof WheelBriefSchema>;
