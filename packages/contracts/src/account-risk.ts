import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(160)
  .refine((x) => x === x.trim());
const source = z
  .string()
  .min(1)
  .max(300)
  .refine((x) => x === x.trim());
const stamp = z.iso
  .datetime({ offset: true })
  .refine((x) => Number.isFinite(Date.parse(x)) && !/\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(x));
const currency = z.string().regex(/^[A-Z]{3}$/);
const weight = z.string().regex(/^(?:0(?:\.\d{1,8})?|1(?:\.0{1,8})?)$/);
const signedFraction = z.string().regex(/^-?(?:0(?:\.\d{1,8})?|1(?:\.0{1,8})?)$/);
const nonzero = (value: string): boolean => /[1-9]/.test(value);
const price = z
  .string()
  .regex(/^\d{1,14}(?:\.\d{1,8})?$/)
  .refine(nonzero);
const quantity = z
  .string()
  .regex(/^-?\d{1,14}$/)
  .refine(nonzero);
const amount = z.string().regex(/^-?\d{1,70}(?:\.\d{1,28})?$/);
const projected = z.string().regex(/^-?\d{1,70}(?:\.\d{1,36})?$/);
const unique = <T>(rows: T[], key: (row: T) => string): boolean =>
  new Set(rows.map(key)).size === rows.length;
const fund = z
  .strictObject({
    assetId: id,
    basis: z.literal('LONG_ONLY_EQUITY_NAV_WEIGHTS'),
    asOf: stamp,
    source,
    components: z
      .array(z.strictObject({ underlyingId: id, label: id, weight: weight.refine(nonzero) }))
      .min(1)
      .max(2000),
  })
  .refine((row) => unique(row.components, (item) => item.underlyingId));
const option = z.strictObject({
  assetId: id,
  underlyingId: id,
  underlyingSymbol: id,
  currency,
  price,
  unit: z.literal('PER_UNDERLYING_UNIT'),
  source,
  asOf: stamp,
  unitDelta: signedFraction.optional(),
});
export function riskUnits(value: string, precision: number): bigint {
  if (!/^-?\d{1,70}(?:\.\d{1,36})?$/.test(value)) return 0n;
  const [whole = '0', fraction = ''] = value.replace(/^-/, '').split('.');
  return (value.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(precision, '0'));
}
const SCALE = 100000000n;
export const AccountRiskInputSchema = z
  .strictObject({
    maxGrossWeight: weight.refine(nonzero),
    shockFraction: signedFraction.refine(nonzero),
    funds: z.array(fund).max(200),
    options: z.array(option).max(1000),
    targets: z
      .array(z.strictObject({ underlyingId: id, weight }))
      .min(1)
      .max(5000)
      .optional(),
  })
  .refine((row) => {
    const limit = riskUnits(row.maxGrossWeight, 8);
    return (
      unique([...row.funds, ...row.options], (item) => item.assetId) &&
      row.funds.reduce((n, item) => n + item.components.length, 0) <= 5000 &&
      (!row.targets ||
        (unique(row.targets, (item) => item.underlyingId) &&
          row.targets.every((item) => riskUnits(item.weight, 8) <= limit) &&
          row.targets.reduce((sum, item) => sum + riskUnits(item.weight, 8), 0n) === SCALE))
    );
  });
const optionEvidence = z.strictObject({
  basis: z.enum(['SNAPSHOT', 'SCENARIO']),
  right: z.enum(['CALL', 'PUT']),
  contracts: quantity,
  multiplier: z.string().regex(/^[1-9]\d{0,13}$/),
  unitDelta: signedFraction,
  deltaSource: source,
  deltaAsOf: stamp,
  price,
  currency,
  fxRate: z
    .string()
    .regex(/^\d{1,14}(?:\.\d{1,12})?$/)
    .refine(nonzero),
});
const contribution = z.strictObject({
  accountId: id,
  snapshotId: id,
  instrumentId: id,
  assetId: id,
  underlyingId: id,
  label: id,
  kind: z.enum(['STOCK', 'ETF', 'OPTION']),
  signed: amount,
  weight,
  source,
  asOf: stamp,
  option: optionEvidence.nullable(),
});
const adjustment = z.strictObject({
  targetWeight: weight,
  targetGross: projected,
  difference: projected,
  action: z.enum(['KEEP', 'REDUCE', 'REVIEW_INCREASE']),
});
const group = z.strictObject({
  underlyingId: id,
  labels: z.array(id).min(1),
  gross: amount,
  net: amount,
  duplicate: z.boolean(),
  offsetting: z.boolean(),
  grossWeight: z
    .string()
    .regex(/^(?:0(?:\.\d{1,12})?|1)$/)
    .nullable(),
  aboveLimit: z.boolean().nullable(),
  shockChange: projected.nullable(),
  adjustment: adjustment.nullable(),
  contributions: z.array(contribution).min(1).max(5000),
});
const issue = z.enum([
  'INCOMPLETE_SNAPSHOT',
  'MISSING_IDENTITY',
  'MISSING_FUND',
  'FUND_COVERAGE',
  'FUND_TIME',
  'UNSUPPORTED_COMPONENT',
  'OPTION_INPUT',
  'OPTION_TIME',
  'OPTION_CONTRACT',
  'OPTION_DELTA',
  'INCONSISTENT_RISK',
  'VALUE_DIRECTION',
  'EXTRA_EVIDENCE',
  'ZERO_EXPOSURE',
  'TARGET_UNIVERSE',
  'CAPACITY',
]);
const abs = (x: bigint): bigint => (x < 0n ? -x : x);
export const AccountRiskReportSchema = z
  .strictObject({
    basis: z.literal('GROSS_UNDERLYING_DELTA_EQUIVALENT'),
    baseCurrency: currency,
    asOf: stamp.nullable(),
    assumptions: AccountRiskInputSchema,
    complete: z.boolean(),
    issues: z.array(
      z.strictObject({ code: issue, accountId: id.nullable(), assetId: id.nullable() }),
    ),
    totals: z.strictObject({ gross: amount, net: amount, shockChange: projected }).nullable(),
    groups: z.array(group).max(5000),
    proposal: z.enum(['NOT_REQUESTED', 'WITHHELD', 'RESEARCH_ONLY']),
    tradingAuthority: z.literal(false),
  })
  .superRefine((risk, context) => {
    const fail = (): void =>
      context.addIssue({ code: 'custom', message: 'Inconsistent risk amount, source or coverage' });
    const { complete, totals, groups, assumptions } = risk;
    const targets = new Map(assumptions.targets?.map((row) => [row.underlyingId, row.weight]));
    const shock = riskUnits(assumptions.shockFraction, 8);
    const limit = riskUnits(assumptions.maxGrossWeight, 8);
    const gross = totals ? riskUnits(totals.gross, 28) : 0n;
    if (
      complete !== !!totals ||
      complete !== (risk.issues.length === 0) ||
      !unique(groups, (row) => row.underlyingId) ||
      risk.proposal !==
        (assumptions.targets ? (complete ? 'RESEARCH_ONLY' : 'WITHHELD') : 'NOT_REQUESTED') ||
      groups.reduce((n, row) => n + row.contributions.length, 0) > 5000
    )
      fail();
    if (
      totals &&
      (!risk.asOf ||
        gross <= 0n ||
        groups.reduce((sum, row) => sum + riskUnits(row.gross, 28), 0n) !== gross ||
        groups.reduce((sum, row) => sum + riskUnits(row.net, 28), 0n) !==
          riskUnits(totals.net, 28) ||
        riskUnits(totals.net, 28) * shock !== riskUnits(totals.shockChange, 36) ||
        (targets.size > 0 && targets.size !== groups.length))
    )
      fail();
    for (const g of groups) {
      const rows = g.contributions;
      const weight = riskUnits(g.gross, 28);
      const signed = riskUnits(g.net, 28);
      const labels = new Set(rows.map((row) => row.label));
      if (
        !unique(rows, (row) => JSON.stringify([row.snapshotId, row.instrumentId])) ||
        !unique(g.labels, (label) => label) ||
        labels.size !== g.labels.length ||
        g.labels.some((label) => !labels.has(label)) ||
        rows.reduce((sum, row) => sum + abs(riskUnits(row.signed, 28)), 0n) !== weight ||
        rows.reduce((sum, row) => sum + riskUnits(row.signed, 28), 0n) !== signed ||
        g.duplicate !== rows.filter((row) => riskUnits(row.signed, 28) !== 0n).length > 1 ||
        g.offsetting !== weight > abs(signed)
      )
        fail();
      for (const row of rows) {
        if (
          !risk.asOf ||
          Date.parse(risk.asOf) !== Date.parse(row.asOf) ||
          row.underlyingId !== g.underlyingId ||
          (row.kind === 'OPTION') !== !!row.option ||
          riskUnits(row.weight, 8) <= 0n
        )
          fail();
        const leg = row.option;
        if (leg) {
          const delta = riskUnits(leg.unitDelta, 8);
          if (
            (leg.right === 'CALL' ? delta < 0n : delta > 0n) ||
            Date.parse(leg.deltaAsOf) !== Date.parse(row.asOf) ||
            riskUnits(leg.contracts, 0) *
              riskUnits(leg.multiplier, 0) *
              delta *
              riskUnits(leg.price, 8) *
              riskUnits(leg.fxRate, 12) !==
              riskUnits(row.signed, 28)
          )
            fail();
        }
      }
      if (!complete) {
        if (
          g.grossWeight !== null ||
          g.aboveLimit !== null ||
          g.shockChange !== null ||
          g.adjustment
        )
          fail();
        continue;
      }
      if (
        gross <= 0n ||
        g.grossWeight === null ||
        riskUnits(g.grossWeight, 12) !== (weight * 10n ** 12n) / gross ||
        g.aboveLimit !== weight * SCALE > gross * limit ||
        g.shockChange === null ||
        riskUnits(g.shockChange, 36) !== signed * shock ||
        !!g.adjustment !== !!targets.size
      )
        fail();
      if (g.adjustment) {
        const target = targets.get(g.underlyingId);
        const goal = gross * riskUnits(g.adjustment.targetWeight, 8);
        const difference = goal - weight * SCALE;
        if (
          !target ||
          target !== g.adjustment.targetWeight ||
          riskUnits(g.adjustment.targetGross, 36) !== goal ||
          riskUnits(g.adjustment.difference, 36) !== difference ||
          g.adjustment.action !==
            (difference > 0n ? 'REVIEW_INCREASE' : difference < 0n ? 'REDUCE' : 'KEEP')
        )
          fail();
      }
    }
  });
export type AccountRiskInput = z.infer<typeof AccountRiskInputSchema>;
export type AccountRiskReport = z.infer<typeof AccountRiskReportSchema>;
