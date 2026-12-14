import { z } from 'zod';

const id = z.string().min(1).max(120);
const source = z.string().min(1).max(300);
const time = z.iso.datetime({ offset: true });
const currency = z.string().regex(/^[A-Z]{3}$/);
const amount = z.string().regex(/^-?(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/);
const weight = z.string().regex(/^(?:0(?:\.\d{1,8})?|1(?:\.0{1,8})?)$/);
const identity = z.strictObject({ id, label: id });
export const PortfolioExposureInputSchema = z.strictObject({
  baseCurrency: currency,
  valuationAt: time,
  maxAgeSeconds: z.number().int().min(1).max(2592000),
  maxGrossWeight: weight,
  inputSource: source,
  positions: z
    .array(
      z.strictObject({
        accountRef: id,
        positionRef: id,
        instrumentId: id,
        symbol: id,
        assetClass: z.enum(['STOCK', 'ETF', 'OPTION', 'OTHER']),
        currency,
        signedMarketValue: amount.nullable(),
        valuedAt: time.nullable(),
        mapping: z
          .strictObject({
            source,
            asOf: time,
            underlying: identity,
          })
          .nullable(),
        composition: z
          .strictObject({
            basis: z.literal('LONG_ONLY_EQUITY_NAV_WEIGHTS'),
            source,
            asOf: time,
            components: z.array(identity.extend({ weight }).strict()).min(1).max(100),
          })
          .nullable(),
      }),
    )
    .min(1)
    .max(100),
  fx: z
    .array(
      z.strictObject({
        from: currency,
        to: currency,
        rate: z.string().regex(/^(?:0|[1-9]\d{0,17})(?:\.\d{1,12})?$/),
        asOf: time,
        source,
      }),
    )
    .max(50),
});
const exactAmount = z.string().regex(/^-?(?:0|[1-9]\d{0,63})(?:\.\d{1,28})?$/);
const contribution = z.strictObject({
  accountRef: id,
  positionRef: id,
  instrumentId: id,
  symbol: id,
  signedBaseValue: exactAmount,
  grossBaseValue: exactAmount,
  weight,
  mappingSource: source,
  mappingAsOf: time,
});
export const PortfolioExposureReportSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    provenance: z.literal('INPUT_DECLARED_UNVERIFIED'),
    baseCurrency: currency,
    valuationAt: time,
    maxAgeSeconds: z.number().int().min(1).max(2592000),
    maxGrossWeight: weight,
    inputSource: source,
    complete: z.boolean(),
    grossConvertedValue: exactAmount,
    grossMappedValue: exactAmount,
    grossUnmappedValue: exactAmount,
    groups: z
      .array(
        z.strictObject({
          underlyingId: id,
          labels: z.array(id).min(1).max(10000),
          signedBaseValue: exactAmount,
          grossBaseValue: exactAmount,
          duplicateExposure: z.boolean(),
          grossWeight: z.number().finite().min(0).max(1).nullable(),
          aboveLimit: z.boolean().nullable(),
          contributions: z.array(contribution).min(1).max(100),
        }),
      )
      .max(10000),
    positions: z
      .array(
        z.strictObject({
          accountRef: id,
          positionRef: id,
          instrumentId: id,
          symbol: id,
          currency,
          signedMarketValue: amount.nullable(),
          valuedAt: time.nullable(),
          signedBaseValue: exactAmount.nullable(),
          fx: PortfolioExposureInputSchema.shape.fx.element.nullable(),
          reasons: z.array(z.string().min(1).max(80)).max(20),
        }),
      )
      .max(100),
    orderSubmitted: z.literal(false),
  })
  .superRefine((report, context) => {
    const fail = (): void => {
      context.addIssue({
        code: 'custom',
        message: 'Exposure amounts, identities or coverage do not reconcile',
      });
    };
    const integer = (value: string, scale = 28): bigint => {
      if (!/^-?\d{1,64}(?:\.\d{1,28})?$/.test(value)) {
        fail();
        return 0n;
      }
      const negative = value.startsWith('-');
      const [whole = '0', fraction = ''] = (negative ? value.slice(1) : value).split('.');
      return (
        (negative ? -1n : 1n) *
        (BigInt(whole) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0')))
      );
    };
    const abs = (value: bigint): bigint => (value < 0n ? -value : value);
    const key = (value: { accountRef: string; positionRef: string }): string =>
      JSON.stringify([value.accountRef, value.positionRef]);
    const timely = (value: string): boolean =>
      Date.parse(value) <= Date.parse(report.valuationAt) &&
      Date.parse(report.valuationAt) - Date.parse(value) <= report.maxAgeSeconds * 1000;
    const positions = new Map(report.positions.map((row) => [key(row), row]));
    const total = integer(report.grossConvertedValue);
    const mapped = integer(report.grossMappedValue);
    const unknown = integer(report.grossUnmappedValue);
    if (
      positions.size !== report.positions.length ||
      new Set(report.groups.map((row) => row.underlyingId)).size !== report.groups.length ||
      total < 0n ||
      mapped < 0n ||
      unknown < 0n ||
      mapped + unknown !== total
    )
      fail();
    if (
      report.positions.reduce(
        (sum, row) => sum + (row.signedBaseValue === null ? 0n : abs(integer(row.signedBaseValue))),
        0n,
      ) !== total
    )
      fail();
    if (report.groups.reduce((sum, row) => sum + integer(row.grossBaseValue), 0n) !== mapped)
      fail();
    if (
      report.complete !==
      (report.positions.every((row) => row.reasons.length === 0 && row.signedBaseValue !== null) &&
        mapped === total)
    )
      fail();
    const allocations = new Map<string, bigint>();
    for (const group of report.groups) {
      const gross = integer(group.grossBaseValue);
      const signed = integer(group.signedBaseValue);
      if (
        gross < 0n ||
        new Set(group.contributions.map(key)).size !== group.contributions.length ||
        group.contributions.reduce((sum, row) => sum + integer(row.signedBaseValue), 0n) !==
          signed ||
        group.contributions.reduce((sum, row) => sum + integer(row.grossBaseValue), 0n) !== gross
      )
        fail();
      if (
        group.duplicateExposure !==
        group.contributions.filter((row) => integer(row.grossBaseValue) > 0n).length > 1
      )
        fail();
      for (const contribution of group.contributions) {
        if (!timely(contribution.mappingAsOf) || integer(contribution.weight, 8) <= 0n) fail();
        const original = positions.get(key(contribution));
        const value = integer(contribution.signedBaseValue);
        if (
          integer(contribution.grossBaseValue) !== abs(value) ||
          !original ||
          original.signedBaseValue === null ||
          original.instrumentId !== contribution.instrumentId ||
          original.symbol !== contribution.symbol
        )
          fail();
        else if (
          value * 100_000_000n !==
          integer(original.signedBaseValue) * integer(contribution.weight, 8)
        )
          fail();
        allocations.set(key(contribution), (allocations.get(key(contribution)) ?? 0n) + abs(value));
      }
      if (report.complete && total > 0n) {
        const expected = Number((gross * 1_000_000_000_000n) / total) / 1e12;
        if (
          group.grossWeight === null ||
          Math.abs(group.grossWeight - expected) > 1e-12 ||
          group.aboveLimit !== gross * 100_000_000n > total * integer(report.maxGrossWeight, 8)
        )
          fail();
      } else if (group.grossWeight !== null || group.aboveLimit !== null) fail();
    }
    for (const row of report.positions) {
      if (row.signedBaseValue !== null) {
        const converted = integer(row.signedBaseValue);
        if (!row.valuedAt || !timely(row.valuedAt) || (row.fx && !timely(row.fx.asOf))) fail();
        if (row.signedMarketValue === null || row.valuedAt === null) fail();
        else if (row.currency === report.baseCurrency) {
          if (row.fx !== null || converted !== integer(row.signedMarketValue)) fail();
        } else if (
          !row.fx ||
          row.fx.from !== row.currency ||
          row.fx.to !== report.baseCurrency ||
          integer(row.fx.rate, 12) <= 0n ||
          converted !== integer(row.signedMarketValue, 8) * integer(row.fx.rate, 12) * 100_000_000n
        )
          fail();
        if ((allocations.get(key(row)) ?? 0n) > abs(converted)) fail();
      }
    }
  });
export type PortfolioExposureInput = z.infer<typeof PortfolioExposureInputSchema>;
export type PortfolioExposureReport = z.infer<typeof PortfolioExposureReportSchema>;
