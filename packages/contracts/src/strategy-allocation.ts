import { IbkrPaperAccountIdSchema } from './account-id.ts';
import {
  AllocationCalendarSchema,
  AllocationAssetClassSchema,
  AllocationEquitiesSchema,
  MixedCoverageSchema,
  MixedReservationsSchema,
  AllocationContractSchema,
} from './allocation-mixed.ts';
import { AccessScopesSchema as scopes } from './access-scopes.ts';
import { RunDiagnosticsSchema } from './run-diagnostics.ts';
import { z } from 'zod';

const id = z.string().min(1).max(160);
const minor = z.string().regex(/^(0|[1-9]\d{0,15})$/);
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/);
const time = z.string().datetime({ offset: true });
const targets = z
  .array(
    z.strictObject({
      symbol,
      assetClass: AllocationAssetClassSchema.optional(),
      weightBps: z.number().int().min(1).max(10000),
    }),
  )
  .min(1)
  .max(100)
  .refine(
    (rows) =>
      new Set(rows.map((r) => r.symbol)).size === rows.length &&
      rows.reduce((n, r) => n + r.weightBps, 0) <= 10000,
    'Symbols must be unique; weights must total at most 10000 basis points.',
  );
export const AllocationConfigurationSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  accountId: IbkrPaperAccountIdSchema,
  environment: z.literal('PAPER'),
  currency: z.literal('USD'),
  capitalMinor: minor.refine((v) => v !== '0'),
  pauseBelowNavMinor: minor,
  cashReserveMinor: minor,
  feePerOrderMinor: minor,
  minimumTradeMinor: minor,
  maxSnapshotAgeSeconds: z.number().int().min(1).max(86400),
  schedule: AllocationCalendarSchema.nullable(),
  sleeves: z
    .array(
      z.strictObject({
        strategyVersionId: id,
        weightBps: z.number().int().min(1).max(10000),
        targets,
      }),
    )
    .min(1)
    .max(20)
    .refine(
      (rows) =>
        new Set(rows.map((r) => r.strategyVersionId)).size === rows.length &&
        rows.reduce((n, r) => n + r.weightBps, 0) <= 10000,
      'Strategy versions must be unique; weights must total at most 10000 basis points.',
    ),
  acknowledgedResearchOnly: z.literal(true),
});
export const AllocationOpenStockOrdersSchema = z.strictObject({
  cashBasis: z.literal('TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS'),
  coverageConfirmed: z.literal(true),
  noOtherObligations: z.literal(true),
  cashIncludesFees: z.literal(true),
  orders: z
    .array(
      z.strictObject({
        orderId: id.refine((value) => value.trim() === value),
        symbol,
        side: z.enum(['BUY', 'SELL']),
        remainingQuantity: z.number().int().positive().max(1_000_000_000),
        limitPriceMinor: minor.refine((value) => value !== '0'),
        cashReservedMinor: minor,
      }),
    )
    .min(1)
    .max(500)
    .refine((rows) => new Set(rows.map((row) => row.orderId)).size === rows.length),
});
export const AllocationUnencumberedSnapshotSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  currency: z.literal('USD'),
  asOf: time,
  source: z.string().trim().min(1).max(300),
  authority: z.literal('USER_CONFIRMED_SNAPSHOT'),
  cashMinor: minor,
  positions: z
    .array(
      z.strictObject({
        symbol,
        quantity: z.number().int().min(0).max(1_000_000_000),
        priceMinor: minor.refine((v) => v !== '0'),
      }),
    )
    .min(1)
    .max(200)
    .refine(
      (rows) => new Set(rows.map((r) => r.symbol)).size === rows.length,
      'Duplicate position.',
    ),
  completeLongOnlyStocks: z.literal(true),
  noOpenOrdersOrOtherObligations: z.literal(true),
});
const stockSnapshot = AllocationUnencumberedSnapshotSchema.extend({
  noOpenOrdersOrOtherObligations: z.boolean(),
  openStockOrders: AllocationOpenStockOrdersSchema.optional(),
}).refine(
  (value) => value.noOpenOrdersOrOtherObligations === (value.openStockOrders === undefined),
  'Confirm either no obligations or a complete stock-order reservation list, never both.',
);
const mixedSnapshot = AllocationUnencumberedSnapshotSchema.extend({
  positions: AllocationEquitiesSchema,
  completeLongOnlyStocks: z.literal(false),
  noOpenOrdersOrOtherObligations: z.literal(false),
  mixed: MixedCoverageSchema,
});
export const AllocationSnapshotSchema = z.discriminatedUnion('completeLongOnlyStocks', [
  stockSnapshot,
  mixedSnapshot,
]);
export const AllocationPlanSchema = AllocationConfigurationSchema.extend({
  diagnostics: RunDiagnosticsSchema.optional(),
  id,
  revision: z.number().int().positive(),
  state: z.enum(['ACTIVE', 'PAUSED']),
  pauseReason: z.string().nullable(),
  requiredScopes: scopes,
  snapshot: AllocationSnapshotSchema.nullable(),
  nextRunAt: time.nullable(),
  lastReportId: id.nullable(),
  createdAt: time,
});
export const AllocationAdjustmentSchema = z.strictObject({
  assetClass: AllocationAssetClassSchema.optional(),
  option: AllocationContractSchema.optional(),
  symbol,
  side: z.enum(['BUY', 'SELL']),
  quantity: z.number().int().positive().max(1_000_000_000),
  priceMinor: minor,
  notionalMinor: z.string().regex(/^\d+$/),
  feeMinor: minor,
  estimatedOnly: z.literal(true),
});
const calculatedMinor = z.string().regex(/^(0|[1-9]\d{0,30})$/);
export const AllocationCalculationSchema = z.strictObject({
  mixedReservations: MixedReservationsSchema.optional(),
  stockOrderReservations: z
    .strictObject({
      cashReservedMinor: calculatedMinor,
      availableAfterReservationsMinor: calculatedMinor,
      blockedSymbols: z.array(symbol),
      reservedShares: z.array(
        z.strictObject({ symbol, quantity: z.number().int().positive().max(1_000_000_000) }),
      ),
    })
    .optional(),
  navMinor: calculatedMinor,
  allocatedMinor: calculatedMinor,
  unallocatedMinor: calculatedMinor,
  funds: z.array(z.strictObject({ strategyVersionId: id, amountMinor: calculatedMinor })),
  targets: z.array(
    z.strictObject({
      symbol,
      assetClass: AllocationAssetClassSchema.optional(),
      amountMinor: calculatedMinor,
      quantity: z.number().int().nonnegative().max(1_000_000_000),
    }),
  ),
  adjustments: z.array(AllocationAdjustmentSchema),
  skipped: z.array(z.strictObject({ symbol, reason: z.string() })),
  cashAfterBuysMinor: calculatedMinor,
  projectedCashMinor: calculatedMinor,
});
export const AllocationReportSchema = z.strictObject({
  diagnostics: RunDiagnosticsSchema.optional(),
  id,
  planId: id,
  planRevision: z.number().int().positive(),
  accountId: IbkrPaperAccountIdSchema,
  createdAt: time,
  occurrenceAt: time.nullable(),
  status: z.enum(['REVIEW_REQUIRED', 'PAUSED', 'BLOCKED']),
  reason: z.string().nullable(),
  configuration: AllocationConfigurationSchema,
  snapshot: AllocationSnapshotSchema.nullable(),
  calculation: AllocationCalculationSchema.nullable(),
  requiredScopes: scopes,
  orderSubmitted: z.literal(false),
});
export const AllocationListSchema = z.strictObject({
  plans: z.array(AllocationPlanSchema),
  reports: z.array(AllocationReportSchema),
  schedulingEnabled: z.boolean(),
});
export const AllocationReadSchema = z.strictObject({ allowedScopes: scopes });
export const AllocationSaveSchema = z.strictObject({
  id: id.optional(),
  expectedRevision: z.number().int().nonnegative(),
  configuration: AllocationConfigurationSchema,
  allowedScopes: scopes,
});
export const AllocationMutationSchema = z.strictObject({
  id,
  expectedRevision: z.number().int().positive(),
  allowedScopes: scopes,
});
export const AllocationSnapshotInputSchema = AllocationMutationSchema.extend({
  snapshot: AllocationSnapshotSchema,
});
export const AllocationDraftInputSchema = AllocationMutationSchema.extend({ reportId: id, symbol });
export const AllocationDraftResultSchema = z.strictObject({
  draftId: id,
  reportId: id,
  orderSubmitted: z.literal(false),
});

export type AllocationConfiguration = z.infer<typeof AllocationConfigurationSchema>;
export type AllocationSnapshot = z.infer<typeof AllocationSnapshotSchema>;
export type AllocationPlan = z.infer<typeof AllocationPlanSchema>;
export type AllocationReport = z.infer<typeof AllocationReportSchema>;
