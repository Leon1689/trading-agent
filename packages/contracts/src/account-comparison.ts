import {
  AccountRiskInputSchema,
  AccountRiskReportSchema,
  type AccountRiskReport,
  riskUnits,
} from './account-risk.ts';
import { z } from 'zod';
const id = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => value.trim() === value);
const source = z
  .string()
  .min(1)
  .max(300)
  .refine((value) => value.trim() === value);
const currency = z.string().regex(/^[A-Z]{3}$/);
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && !/\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(value),
  );
const exact = z.string().regex(/^-?\d{1,48}(?:\.\d{1,20})?$/);
const rate = z
  .string()
  .regex(/^(?:0|[1-9]\d{0,13})(?:\.\d{1,12})?$/)
  .refine((value) => /[1-9]/.test(value));
const zone = z
  .string()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: value }).format(0);
      return !/^[+-]/.test(value);
    } catch {
      return false;
    }
  });
const quote = z.strictObject({ from: currency, to: currency, rate, asOf: instant, source });
const identity = z.strictObject({ instrumentId: id, assetId: id, source });
export const SnapshotSecuritySchema = identity.extend({ asOf: instant });
const link = identity.extend({ accountId: id });
const unique = <T>(items: T[], key: (item: T) => string): boolean =>
  new Set(items.map(key)).size === items.length;
export const AccountComparisonInputSchema = z
  .strictObject({
    baseCurrency: currency,
    timeZone: zone,
    risk: AccountRiskInputSchema.optional(),
    previousSnapshots: z.record(id, id).optional(),
    fx: z.array(quote).max(200),
    identities: z.array(link).max(2000),
  })
  .refine(
    (input) =>
      input.fx.every((row) => row.to === input.baseCurrency && row.from !== row.to) &&
      unique(input.fx, (row) => JSON.stringify([row.from, Date.parse(row.asOf)])) &&
      unique(input.identities, (row) => JSON.stringify([row.accountId, row.instrumentId])),
    'Supply one source-to-base quote per currency and instant and one identity per account instrument',
  );
const totals = z.strictObject({ cash: exact, positions: exact, assets: exact });
const issue = z.enum([
  'SNAPSHOT_SET',
  'TIME',
  'COVERAGE',
  'DUPLICATE_CUSTODY',
  'DUPLICATE_ROW',
  'CASH',
  'POSITION',
  'IDENTITY',
  'AMBIGUOUS_ASSET',
  'CONFLICT',
  'FX',
  'EXTRA_INPUT',
  'HISTORY',
]);
const kind = z.enum(['STOCK', 'ETF', 'OPTION', 'OTHER']);
const position = z.strictObject({
  instrumentId: id,
  symbol: z.string().nullable(),
  assetClass: kind,
  currency: currency.nullable(),
  quantity: exact.nullable(),
  marketValue: exact.nullable(),
  converted: exact.nullable(),
  assetId: id.nullable(),
  identitySource: source.nullable(),
  authority: z.enum(['SNAPSHOT', 'DECLARED', 'UNRESOLVED']),
});
const account = z.strictObject({
  accountId: id,
  snapshotId: id,
  custodyAccountId: z.string().nullable(),
  source: z.string().nullable(),
  asOf: z.string().nullable(),
  receivedAt: z.string().nullable(),
  cash: z.array(
    z.strictObject({
      currency: currency.nullable(),
      amount: exact.nullable(),
      converted: exact.nullable(),
    }),
  ),
  positions: z.array(position),
  totals: totals.nullable(),
  issues: z.array(issue),
});
const asset = z.strictObject({
  assetId: id,
  assetClass: kind,
  quantity: exact,
  converted: exact,
  accounts: z.array(id).min(1),
  symbols: z.array(z.string()),
});
const period = z.strictObject({
  asOf: instant.nullable(),
  mode: z.string(),
  environment: z.string(),
  accounts: z.array(account).max(20),
  issues: z.array(issue),
  assets: z.array(asset),
  totals: totals.nullable(),
});
function tiesToPeriod(
  risk: AccountRiskReport,
  current: z.infer<typeof period>,
  base: string,
  fx: z.infer<typeof quote>[],
  statement: boolean,
): boolean {
  if (
    risk.baseCurrency !== base ||
    risk.asOf !== current.asOf ||
    (risk.complete && !current.totals)
  )
    return false;
  const fixed = new Map(
    current.accounts.flatMap((account) =>
      account.positions.map(
        (row) =>
          [JSON.stringify([account.accountId, account.snapshotId, row.instrumentId]), row] as const,
      ),
    ),
  );
  const funds = new Map(
    risk.assumptions.funds.map((item) => [
      item.assetId,
      { ...item, byId: new Map(item.components.map((c) => [c.underlyingId, c])) },
    ]),
  );
  const options = new Map(risk.assumptions.options.map((item) => [item.assetId, item]));
  const rates = new Map(
    fx
      .filter((row) => current.asOf && Date.parse(row.asOf) === Date.parse(current.asOf))
      .map((row) => [row.from, row.rate]),
  );
  const weights = new Map<string, bigint>();
  for (const group of risk.groups)
    for (const item of group.contributions) {
      const key = JSON.stringify([item.accountId, item.snapshotId, item.instrumentId]);
      const row = fixed.get(key);
      if (
        !row ||
        !row.assetId ||
        row.assetId !== item.assetId ||
        row.assetClass !== item.kind ||
        row.converted === null
      )
        return false;
      const allocation = riskUnits(item.weight, 8);
      weights.set(key, (weights.get(key) ?? 0n) + allocation);
      if (
        item.kind !== 'OPTION' &&
        riskUnits(item.signed, 28) !== riskUnits(row.converted, 20) * allocation
      )
        return false;
      if (item.kind === 'STOCK') {
        if (
          item.underlyingId !== item.assetId ||
          item.source !== row.identitySource ||
          item.label !== (row.symbol ?? row.assetId) ||
          item.weight !== '1'
        )
          return false;
      } else if (item.kind === 'ETF') {
        const fund = funds.get(item.assetId);
        const component = fund?.byId.get(item.underlyingId);
        if (
          !fund ||
          item.source !== fund.source ||
          item.asOf !== fund.asOf ||
          component?.weight !== item.weight ||
          component.label !== item.label
        )
          return false;
      } else {
        const leg = item.option;
        const quote = options.get(item.assetId);
        if (
          !leg ||
          !quote ||
          quote.price !== leg.price ||
          leg.currency !== quote.currency ||
          leg.currency !== row.currency ||
          leg.contracts !== row.quantity ||
          quote.source !== item.source ||
          quote.asOf !== item.asOf ||
          item.weight !== '1' ||
          item.underlyingId !== quote.underlyingId ||
          item.label !== quote.underlyingSymbol ||
          leg.fxRate !==
            (leg.currency === base
              ? '1'
              : rates.get(leg.currency)?.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1'))
        )
          return false;
        if (
          quote.unitDelta === undefined
            ? leg.basis !== 'SNAPSHOT' || statement
            : leg.basis !== 'SCENARIO' ||
              leg.deltaSource !== quote.source ||
              riskUnits(leg.unitDelta, 8) !== riskUnits(quote.unitDelta, 8)
        )
          return false;
      }
    }
  return !risk.complete || [...fixed.keys()].every((key) => weights.get(key) === 100000000n);
}
export const AccountComparisonReportSchema = z
  .strictObject({
    basis: z.literal('REPORTED_CASH_PLUS_POSITIONS'),
    baseCurrency: currency,
    timeZone: zone,
    fx: z.array(quote).max(200),
    provenance: z.enum(['FIXED_SNAPSHOTS_WITH_DECLARED_INPUTS', 'HUMAN_STATEMENTS_UNVERIFIED']),
    risk: AccountRiskReportSchema.optional(),
    current: period,
    previous: period.nullable(),
    change: z
      .strictObject({
        kind: z.enum(['DAY', 'INTERVAL']),
        amounts: totals,
        assets: z.array(z.strictObject({ assetId: id, converted: exact })),
      })
      .nullable(),
    issues: z.array(issue),
    complete: z.boolean(),
    includesCashFlows: z.literal(true),
    tradingAuthority: z.literal(false),
  })
  .superRefine((value, context) => {
    const fail = (): void =>
      context.addIssue({
        code: 'custom',
        message: 'Comparison totals and fixed identities must agree',
      });
    if (
      value.risk &&
      !tiesToPeriod(
        value.risk,
        value.current,
        value.baseCurrency,
        value.fx,
        value.provenance === 'HUMAN_STATEMENTS_UNVERIFIED',
      )
    )
      fail();
    const units = (s: string): bigint => {
      if (!/^-?\d{1,48}(?:\.\d{1,20})?$/.test(s)) {
        fail();
        return 0n;
      }
      const [whole = '0', fraction = ''] = s.replace(/^-/, '').split('.');
      return (s.startsWith('-') ? -1n : 1n) * BigInt(whole + fraction.padEnd(20, '0'));
    };
    const sum = (items: (string | null)[]): bigint =>
      items.reduce((total, item) => total + (item === null ? 0n : units(item)), 0n);
    const fields = ['cash', 'positions', 'assets'] as const;
    const scale = 10n ** 20n;
    const rates = new Map<string, bigint>();
    for (const item of value.fx) {
      const key = JSON.stringify([item.from, Date.parse(item.asOf)]);
      if (rates.has(key) || item.to !== value.baseCurrency || item.from === value.baseCurrency)
        fail();
      rates.set(key, units(item.rate));
    }
    const verify = (
      currency: string | null,
      asOf: string | null,
      amount: string | null,
      converted: string | null,
    ): boolean => {
      if (!currency || !asOf || amount === null || converted === null) return false;
      const fx =
        currency === value.baseCurrency
          ? scale
          : rates.get(JSON.stringify([currency, Date.parse(asOf)]));
      return fx !== undefined && fx > 0n && units(amount) * fx === units(converted) * scale;
    };
    const seen = new Set<string>();
    for (const point of [value.current, value.previous]) {
      if (!point) continue;
      if (
        point.totals &&
        (!unique(point.accounts, (row) => row.custodyAccountId ?? row.accountId) ||
          !['PAPER', 'LIVE', 'LOCAL_SIM'].includes(point.environment) ||
          (value.provenance === 'HUMAN_STATEMENTS_UNVERIFIED'
            ? point.mode !== 'STATEMENT'
            : !['synthetic', 'live', 'PAPER', 'LIVE', 'LOCAL_SIM'].includes(point.mode)))
      )
        fail();
      if (
        !unique(point.accounts, (row) => row.accountId) ||
        !unique(point.assets, (row) => row.assetId)
      )
        fail();
      for (const row of point.accounts) {
        if (seen.has(row.snapshotId)) fail();
        seen.add(row.snapshotId);
        if (!row.totals) {
          if (!row.issues.length) fail();
          continue;
        }
        if (
          row.issues.length ||
          !row.cash.length ||
          !row.source?.trim() ||
          !row.asOf ||
          !instant.safeParse(row.asOf).success ||
          !row.receivedAt ||
          !instant.safeParse(row.receivedAt).success ||
          Date.parse(row.asOf) > Date.parse(row.receivedAt) ||
          !unique(row.positions, (item) => item.instrumentId) ||
          !unique(row.cash, (item) => item.currency ?? '') ||
          row.cash.some((item) => !verify(item.currency, row.asOf, item.amount, item.converted)) ||
          row.positions.some(
            (item) =>
              !item.assetId ||
              item.authority === 'UNRESOLVED' ||
              !item.identitySource ||
              !verify(item.currency, row.asOf, item.marketValue, item.converted) ||
              item.quantity === null ||
              !row.cash.some((cash) => cash.currency === item.currency),
          ) ||
          sum(row.cash.map((item) => item.converted)) !== units(row.totals.cash) ||
          sum(row.positions.map((item) => item.converted)) !== units(row.totals.positions) ||
          units(row.totals.assets) !== units(row.totals.positions) + units(row.totals.cash)
        )
          fail();
      }
      if (point.totals === null) {
        if (point.assets.length || !point.issues.length) fail();
        continue;
      }
      if (
        point.issues.length ||
        !point.asOf ||
        !point.accounts.length ||
        point.accounts.some(
          (row) => !row.totals || !row.asOf || Date.parse(row.asOf) !== Date.parse(point.asOf!),
        )
      )
        fail();
      for (const field of fields)
        if (
          units(point.totals[field]) !==
          sum(point.accounts.map((row) => row.totals?.[field] ?? null))
        )
          fail();
      if (units(point.totals.positions) !== sum(point.assets.map((row) => row.converted))) fail();
      const counts = new Map<
        string,
        {
          quantity: bigint;
          amount: bigint;
          accounts: Set<string>;
          symbols: Set<string>;
          assetClass: string;
        }
      >();
      for (const row of point.accounts)
        for (const line of row.positions) {
          if (!line.assetId || line.quantity === null || line.converted === null) continue;
          const group = counts.get(line.assetId) ?? {
            quantity: 0n,
            amount: 0n,
            accounts: new Set<string>(),
            symbols: new Set<string>(),
            assetClass: line.assetClass,
          };
          if (group.accounts.has(row.accountId) || group.assetClass !== line.assetClass) fail();
          if (line.symbol) group.symbols.add(line.symbol);
          group.accounts.add(row.accountId);
          group.amount += units(line.converted);
          group.quantity += units(line.quantity);
          counts.set(line.assetId, group);
        }
      if (counts.size !== point.assets.length) fail();
      for (const mapped of point.assets) {
        const group = counts.get(mapped.assetId);
        if (
          !group ||
          group.assetClass !== mapped.assetClass ||
          mapped.symbols.length !== group.symbols.size ||
          !unique(mapped.symbols, (s) => s) ||
          mapped.symbols.some((s) => !group.symbols.has(s)) ||
          group.quantity !== units(mapped.quantity) ||
          group.amount !== units(mapped.converted) ||
          mapped.accounts.length !== group.accounts.size ||
          !unique(mapped.accounts, (x) => x) ||
          mapped.accounts.some((key) => !group.accounts.has(key))
        )
          fail();
      }
    }
    if (
      [...value.current.issues, ...(value.previous?.issues ?? [])].some(
        (issue) => !value.issues.includes(issue),
      )
    )
      fail();
    if (
      value.complete !==
      (value.issues.length === 0 && !!value.current.totals && (!value.previous || !!value.change))
    )
      fail();
    if (value.change) {
      if (
        !value.current.totals ||
        !value.previous?.totals ||
        !value.complete ||
        !value.current.asOf ||
        !value.previous.asOf ||
        Date.parse(value.current.asOf) <= Date.parse(value.previous.asOf) ||
        value.current.mode !== value.previous.mode ||
        value.current.environment !== value.previous.environment ||
        value.current.accounts.length !== value.previous.accounts.length ||
        value.current.accounts.some(
          (row) =>
            !value.previous?.accounts.some(
              (old) =>
                old.accountId === row.accountId &&
                row.source === old.source &&
                (row.custodyAccountId ?? row.accountId) === (old.custodyAccountId ?? old.accountId),
            ),
        )
      ) {
        fail();
        return;
      }
      if (!zone.safeParse(value.timeZone).success) {
        fail();
        return;
      }
      // Re-check the calendar label independently of the elapsed number of UTC hours.
      const calendar = new Intl.DateTimeFormat('sv-SE', {
        timeZone: value.timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      });
      const wallTime = (stamp: string): number => {
        const parts = Object.fromEntries(
          calendar.formatToParts(Date.parse(stamp)).map((part) => [part.type, part.value]),
        );
        return (
          Date.parse(
            parts.year +
              '-' +
              parts.month +
              '-' +
              parts.day +
              'T' +
              parts.hour +
              ':' +
              parts.minute +
              ':' +
              parts.second +
              'Z',
          ) + new Date(stamp).getUTCMilliseconds()
        );
      };
      if (
        (wallTime(value.current.asOf) - wallTime(value.previous.asOf) === 86400000) !==
        (value.change.kind === 'DAY')
      )
        fail();
      for (const field of fields)
        if (
          units(value.change.amounts[field]) !==
          units(value.current.totals[field]) - units(value.previous.totals[field])
        )
          fail();
      const moved = new Map<string, bigint>();
      for (const asset of value.previous.assets) moved.set(asset.assetId, -units(asset.converted));
      for (const asset of value.current.assets)
        moved.set(asset.assetId, (moved.get(asset.assetId) ?? 0n) + units(asset.converted));
      if (
        !unique(value.change.assets, (row) => row.assetId) ||
        moved.size !== value.change.assets.length ||
        value.change.assets.some((row) => moved.get(row.assetId) !== units(row.converted))
      )
        fail();
    }
  });
export type AccountComparisonInput = z.infer<typeof AccountComparisonInputSchema>;
export type AccountComparisonReport = z.infer<typeof AccountComparisonReportSchema>;
