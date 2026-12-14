import { z } from 'zod';
import { accountIdSchema, accountRecordIdSchema } from './accounts.ts';
import { UniqueSessionAccountsSchema } from './account-id.ts';
import { ApiScopesSchema } from './api.ts';

const instant = z.iso
  .datetime({ offset: true })
  .refine((value) => Number.isFinite(Date.parse(value)));
const label = z.string().min(1).max(320);
const minor = z
  .string()
  .regex(/^-?\d{1,32}(?:\.\d{1,30})?$/)
  .nullable();
const currency = z.string().regex(/^[A-Z]{3}$/);
export const SessionAccountListSchema = z
  .object({
    accounts: UniqueSessionAccountsSchema,
    selectedAccount: accountIdSchema,
    isPaper: z.boolean(),
  })
  .refine((v) => v.accounts.includes(v.selectedAccount));
export const AccountSessionEvidenceSchema = z
  .strictObject({
    source: z.literal('IBKR_ISERVER_ACCOUNTS'),
    accountId: accountIdSchema,
    listed: z.boolean(),
    selected: z.boolean(),
    isPaper: z.boolean().nullable(),
    observedAt: instant,
  })
  .refine((v) => (!v.selected || v.listed) && v.selected === (v.isPaper !== null));
export const ActivityInputSchema = z.strictObject({
  accountId: accountIdSchema,
  selectionRevision: z.number().int().positive().safe(),
  snapshotId: accountRecordIdSchema.optional(),
  allowedScopes: ApiScopesSchema.refine(
    (scopes) => scopes.length === 2 && scopes.includes('broker') && scopes.includes('portfolio'),
  ),
});
export type ActivityInput = z.infer<typeof ActivityInputSchema>;
export const AccountPolicySchema = z.enum([
  'READ_ONLY',
  'LOCAL_SIM_SEPARATE',
  'IBKR_PAPER_CONFIGURED',
]);
const instrument = {
  instrumentId: label.nullable(),
  symbol: label.nullable(),
  currency: currency.nullable(),
  asOf: instant.nullable(),
};
const order = z.strictObject({
  ...instrument,
  orderId: label.nullable(),
  side: label.nullable(),
  status: label.nullable(),
  orderType: label.nullable(),
  quantity: minor,
  filled: minor,
  remaining: minor,
  price: minor,
});
const execution = z.strictObject({
  ...instrument,
  orderRef: label.nullable(),
  executionId: label.nullable(),
  side: label.nullable(),
  quantity: minor,
  price: minor,
  commission: minor,
  netAmount: minor,
});
const holding = z.strictObject({
  ...instrument,
  assetClass: label.nullable(),
  quantity: minor,
  marketPrice: minor,
  marketValue: minor,
});
const cash = z.strictObject({
  currency: currency.nullable(),
  cash: minor,
  settledCash: minor,
  availableCash: minor,
  buyingPower: minor,
  asOf: instant.nullable(),
});
const fund = z
  .strictObject({
    kind: z.enum(['AVAILABLE_FUNDS', 'BUYING_POWER']),
    value: minor,
    currency: currency.nullable(),
    asOf: instant.nullable(),
    field: z.enum([
      'availablefunds',
      'buyingpower',
      'available_funds',
      'power',
      'availableFunds',
      'buyingPower',
    ]),
  })
  .refine(
    (row) =>
      row.kind ===
        (['availablefunds', 'available_funds', 'availableFunds'].includes(row.field)
          ? 'AVAILABLE_FUNDS'
          : 'BUYING_POWER') &&
      (row.currency !== null || row.value === null),
  );
const section = z.enum(['REPORTED_COMPLETE', 'LIMITED', 'UNAVAILABLE']);
export const AccountActivitySchema = z
  .strictObject({
    accountId: accountIdSchema,
    selectionRevision: z.number().int().positive().safe(),
    snapshotId: accountRecordIdSchema,
    snapshotRevision: z.number().int().positive().safe(),
    readKind: z.enum(['NEW_SNAPSHOT', 'FIXED_SNAPSHOT']),
    source: label.nullable(),
    asOf: instant.nullable(),
    receivedAt: instant.nullable(),
    mode: z.enum(['live', 'synthetic', 'unknown']),
    environment: z.enum(['PAPER', 'LIVE', 'UNKNOWN', 'LOCAL_SIM']),
    accessMode: z.literal('READ_ONLY'),
    executionPolicy: AccountPolicySchema,
    tradingAuthority: z.literal(false),
    liveWritesAllowed: z.literal(false),
    session: AccountSessionEvidenceSchema.nullable(),
    explicitLocalSimulation: z.boolean(),
    funds: z.array(fund).max(2),
    positions: z.array(holding).max(10000),
    cash: z.array(cash).max(1000),
    orders: z.array(order).max(10000),
    executions: z.array(execution).max(10000),
    coverage: z.strictObject({
      positions: section,
      cash: section,
      orders: section,
      executions: section,
      atomic: z.boolean(),
    }),
    warnings: z.array(label).max(150),
  })
  .superRefine((value, ctx) => {
    const fail = (): void =>
      ctx.addIssue({
        code: 'custom',
        message: 'Inconsistent account, authority, time or coverage evidence.',
      });
    const s = value.session;
    if (
      s &&
      (s.accountId !== value.accountId ||
        value.mode !== 'live' ||
        value.source !== 'ibkr' ||
        !value.receivedAt ||
        Date.parse(s.observedAt) > Date.parse(value.receivedAt))
    )
      fail();
    if (value.explicitLocalSimulation && value.mode !== 'synthetic') fail();
    const env = s?.selected
      ? s.isPaper
        ? 'PAPER'
        : 'LIVE'
      : value.explicitLocalSimulation
        ? 'LOCAL_SIM'
        : 'UNKNOWN';
    if (
      value.environment !== env ||
      (value.executionPolicy === 'IBKR_PAPER_CONFIGURED' &&
        (value.source !== 'ibkr' || value.mode !== 'live'))
    )
      fail();
    if (new Set(value.funds.map((row) => row.kind)).size !== value.funds.length) fail();
    for (const key of ['cash', 'positions', 'orders', 'executions'] as const) {
      if (value.coverage[key] === 'UNAVAILABLE' && value[key].length) fail();
    }
    if (
      value.source === 'ibkr' &&
      value.mode === 'live' &&
      (value.coverage.orders === 'REPORTED_COMPLETE' ||
        value.coverage.executions === 'REPORTED_COMPLETE' ||
        value.coverage.atomic)
    )
      fail();
  });
export type AccountPolicy = z.infer<typeof AccountPolicySchema>;
export type AccountActivity = z.infer<typeof AccountActivitySchema>;
