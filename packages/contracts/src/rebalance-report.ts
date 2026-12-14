import { z } from 'zod';

const symbol = z.string().regex(/^[A-Z0-9.-]{1,40}$/);
const amount = z.string().regex(/^\d{1,14}\.\d{2}$/);
const fraction = z.number().finite().min(0).max(1);
const quantity = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const minor = (value: string): bigint => BigInt(value.replace('.', ''));

/** Missing legacy provenance/original holdings remain absent; reported amounts must reconcile. */
export const RebalanceReportSchema = z
  .strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/),
    asOf: z.iso.datetime({ offset: true }).nullish(),
    inputSource: z.string().min(1).max(300).nullish(),
    initialNav: amount,
    initialCash: amount,
    estimatedFees: amount,
    projectedCash: amount,
    projectedNav: amount,
    targetCashWeight: fraction,
    orders: z
      .array(
        z.strictObject({
          symbol,
          assetClass: z.literal('STOCK'),
          side: z.enum(['BUY', 'SELL']),
          positionEffect: z.enum(['OPEN', 'CLOSE']),
          quantity: quantity.positive(),
          limitPrice: amount,
          notional: amount,
          estimatedFees: amount,
          currency: z.string(),
          status: z.literal('RESEARCH_PREVIEW'),
          executed: z.literal(false),
        }),
      )
      .max(200),
    projected: z
      .array(
        z.strictObject({
          symbol,
          initialQuantity: quantity.optional(),
          initialValue: amount.optional(),
          initialWeight: fraction.optional(),
          quantity,
          price: amount,
          value: amount,
          targetWeight: fraction,
          projectedWeight: fraction,
        }),
      )
      .min(1)
      .max(200),
    skipped: z
      .array(
        z.strictObject({
          symbol,
          side: z.enum(['BUY', 'SELL']),
          reason: z.enum(['BELOW_MINIMUM', 'FEE_EXCEEDS_PROCEEDS', 'CASH_COVERAGE']),
        }),
      )
      .max(200),
    methodology: z.literal('LONG_ONLY_WHOLE_SHARES_FEE_BUFFER_SELLS_BEFORE_BUYS'),
    requiresConfirmedPricesAndHoldings: z.literal(true),
    inputAuthority: z.literal('USER_SUPPLIED_SCENARIO'),
    methodVersion: z.literal('research-1.0.0'),
    orderSubmissionEnabled: z.literal(false),
  })
  .superRefine((value, context) => {
    const errors: string[] = [];
    const initialNav = minor(value.initialNav);
    const nav = minor(value.projectedNav);
    const fees = value.orders.reduce((sum, row) => sum + minor(row.estimatedFees), 0n);
    const hasOriginals = value.projected.every((row) => row.initialValue !== undefined);
    const initialAssets = value.projected.reduce(
      (sum, row) => sum + minor(row.initialValue ?? '0.00'),
      0n,
    );
    const assets = value.projected.reduce((sum, row) => sum + minor(row.value), 0n);
    const cashChange = value.orders.reduce(
      (sum, row) =>
        sum + (row.side === 'SELL' ? 1n : -1n) * minor(row.notional) - minor(row.estimatedFees),
      0n,
    );
    if (
      initialNav <= 0n ||
      initialNav > BigInt(Number.MAX_SAFE_INTEGER) ||
      minor(value.estimatedFees) !== fees ||
      initialNav - fees !== nav ||
      (hasOriginals && initialAssets + minor(value.initialCash) !== initialNav) ||
      minor(value.initialCash) + cashChange !== minor(value.projectedCash) ||
      assets + minor(value.projectedCash) !== nav
    )
      errors.push('Report totals do not reconcile');
    const ids = new Set(value.projected.map((row) => row.symbol));
    if (ids.size !== value.projected.length) errors.push('Duplicate projected asset');
    const orderIds = new Set<string>();
    for (const order of value.orders) {
      if (
        orderIds.has(order.symbol) ||
        !ids.has(order.symbol) ||
        order.currency !== value.currency ||
        (order.side === 'BUY' ? 'OPEN' : 'CLOSE') !== order.positionEffect ||
        BigInt(order.quantity) * minor(order.limitPrice) !== minor(order.notional)
      )
        errors.push('Order identity, units or amount conflict');
      orderIds.add(order.symbol);
    }
    for (const row of value.projected) {
      const order = value.orders.find((item) => item.symbol === row.symbol);
      const delta = order ? order.quantity * (order.side === 'BUY' ? 1 : -1) : 0;
      if (
        (row.initialQuantity !== undefined && row.initialQuantity + delta !== row.quantity) ||
        row.quantity - delta < 0 ||
        minor(row.price) <= 0n ||
        (order && order.limitPrice !== row.price) ||
        BigInt(row.quantity) * minor(row.price) !== minor(row.value)
      )
        errors.push('Projected holdings conflict with the proposed changes');
      if (
        Math.abs(row.projectedWeight - (nav === 0n ? 0 : Number(minor(row.value)) / Number(nav))) >
        1e-9
      )
        errors.push('Weights conflict with the report amounts');
      const originals = [row.initialQuantity, row.initialValue, row.initialWeight];
      if (originals.some((item) => item !== undefined)) {
        if (
          row.initialQuantity === undefined ||
          row.initialValue === undefined ||
          row.initialWeight === undefined
        )
          errors.push('Original holding fields must appear together');
        else if (
          BigInt(row.initialQuantity) * minor(row.price) !== minor(row.initialValue) ||
          Math.abs(row.initialWeight - Number(minor(row.initialValue)) / Number(initialNav)) > 1e-9
        )
          errors.push('Original holdings do not match their amounts and weights');
      }
    }
    if (
      Math.abs(
        value.projected.reduce((sum, row) => sum + row.targetWeight, value.targetCashWeight) - 1,
      ) > 1e-9
    )
      errors.push('Target weights and cash do not total one');
    for (const message of new Set(errors)) context.addIssue({ code: 'custom', message });
  });
export type RebalanceReport = z.infer<typeof RebalanceReportSchema>;
