import { assertSnapshotOwner } from './broker-snapshot-identity.ts';
import {
  MoomooAccountsSourceSchema,
  MoomooPositionsSourceSchema,
  MoomooFundsSourceSchema,
} from '../../contracts/src/moomoo-read.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ProviderEnvelope, ReadArguments, ProviderRow } from './provider-values.ts';
import { envelope, reject, string } from './provider-values.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
const prefix = 'MOOMOO-';
const nativeCash = [
  ['hk_cash', 'HKD'],
  ['us_cash', 'USD'],
  ['jp_cash', 'JPY'],
  ['cn_cash', 'CNH'],
  ['sg_cash', 'SGD'],
  ['kr_cash', 'KRW'],
  ['my_cash', 'MYR'],
  ['au_cash', 'AUD'],
] as const;
const amount = (value: string | null | undefined): string | null =>
  value === undefined || value === null || value === '' ? null : value;
/** Fixed official REST reads, no OAuth registration, automatic refresh or trading methods. */
export function createMoomooReadAdapter(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
  key: (reference: string) => string,
): {
  accountIds(): string[];
  broker(operation: string, args: ReadArguments, signal?: AbortSignal): Promise<ProviderEnvelope>;
} {
  return {
    accountIds: () => settings.moomoo?.accountIds.map((id) => prefix + id) ?? [],
    async broker(operation, args, signal) {
      const config = settings.moomoo;
      if (!config) reject('UNCONFIGURED', 'moomoo read connection is not configured', 503);
      if (!['broker.accounts', 'broker.snapshot'].includes(operation))
        reject('UNSUPPORTED', 'Only moomoo account reads are implemented', 501);
      const id =
        operation === 'broker.snapshot'
          ? string(args.accountId, 'accountId', /^MOOMOO-[1-9]\d{0,19}$/, 27)
          : null;
      const rawId = id?.slice(prefix.length);
      if (rawId && !config.accountIds.includes(rawId))
        reject('ACCOUNT_SCOPE', 'Account is outside the configured moomoo allowlist', 403);
      const headers = { authorization: `Bearer ${key(config.accessTokenEnv)}` };
      const read = async (path: string, query: Record<string, string> = {}): Promise<unknown> =>
        transport.get('moomoo', path, query, headers, signal);
      const parsed = MoomooAccountsSourceSchema.safeParse(
        await read('/api/v1.0/accounts/authorized_trd_accs'),
      );
      if (!parsed.success)
        reject('UPSTREAM_SCHEMA', 'moomoo account identity response is invalid', 502);
      if (
        new Set(parsed.data.d.accounts.map((row) => row.account_id)).size !==
        parsed.data.d.accounts.length
      )
        reject('ACCOUNT_IDENTITY', 'moomoo account identity is duplicated', 502);
      const accounts = parsed.data.d.accounts.filter((row) =>
        config.accountIds.includes(row.account_id),
      );
      if (operation === 'broker.accounts')
        return envelope(
          'moomoo',
          accounts.map((row) => ({
            accountId: prefix + row.account_id,
            currency: null,
            accountType: `${row.security_firm} / ${row.acc_type}`,
          })),
          {
            accessMode: 'READ_ONLY',
            asOf: null,
            missing: [
              'source_timestamp',
              'account_region_and_trading_permissions_not_independently_verified',
            ],
          },
        );
      const account = accounts.find((row) => row.account_id === rawId);
      if (!account)
        reject(
          'ACCOUNT_UNAVAILABLE',
          'Configured account is not authorized by the current moomoo token',
          403,
        );
      if (account.security_firm === 'FUTUJP' || account.sub_accounts?.length)
        reject('UNSUPPORTED_ACCOUNT', 'JP subaccount/category handling is not implemented', 501);
      const rawPositions = await read(`/api/v1.0/accounts/${account.account_id}/positions`);
      assertSnapshotOwner(rawPositions, account.account_id);
      const positions = MoomooPositionsSourceSchema.safeParse(rawPositions);
      if (!positions.success) reject('UPSTREAM_SCHEMA', 'moomoo position response is invalid', 502);
      const rawFunds = await read(`/api/v1.0/accounts/${account.account_id}/funds`, {
        currency: config.fundsCurrency,
      });
      assertSnapshotOwner(rawFunds, account.account_id);
      const funds = MoomooFundsSourceSchema.safeParse(rawFunds);
      if (!funds.success) reject('UPSTREAM_SCHEMA', 'moomoo funds response is invalid', 502);
      if (funds.data.d.currency !== config.fundsCurrency)
        reject('UPSTREAM_SCHEMA', 'moomoo funds currency does not match requested currency', 502);
      if (new Set(positions.data.d.map((row) => row.code)).size !== positions.data.d.length)
        reject(
          'DUPLICATE_POSITION',
          'Multiple source positions share an unresolved instrument identity',
          502,
        );
      const missing = [
        'source_valuation_timestamp',
        'non_atomic_snapshot',
        'orders_and_fills_not_requested',
        'fees_and_corporate_actions_not_reconstructed',
        'settled_and_csp_available_cash_unknown',
        'funds_summary_uses_provider_fx_without_observation_time',
      ];
      const normalized: ProviderRow[] = positions.data.d
        .slice(0, settings.limits.maxItems)
        .map((row) => {
          const instrumentId = `MOOMOO-${row.code}`;
          const long = row.position_side === 'LONG';
          if (
            long &&
            (amount(row.qty) === null ||
              row.qty?.startsWith('-') ||
              amount(row.market_val) === null ||
              row.market_val?.startsWith('-'))
          )
            missing.push(`position:${instrumentId}.quantity_or_value_unknown`);
          if (!long) missing.push(`position:${instrumentId}.signed_quantity_and_value_unverified`);
          const nonnegative = (value: string | null | undefined): string | null => {
            const parsed = amount(value);
            return parsed !== null && !parsed.startsWith('-') ? parsed : null;
          };
          return {
            instrumentId,
            symbol: row.code,
            sourcePositionId: row.position_id ?? null,
            quantity: long ? nonnegative(row.qty) : null,
            currency: row.currency,
            assetClass: row.security_type,
            marketPrice: amount(row.nominal_price),
            marketValue: long ? nonnegative(row.market_val) : null,
            brokerCostBasis: row.cost_price_valid === true ? amount(row.cost_price) : null,
            costBasisUnit: 'moomoo_native_diluted_or_average_cost_not_personal_wheel_cost',
            multiplier: null,
            asOf: null,
            sourceObservation: {
              positionSide: row.position_side,
              quantity: amount(row.qty),
              marketValue: amount(row.market_val),
              costPriceValid: row.cost_price_valid ?? null,
            },
          };
        });
      const complete = positions.data.d.length <= settings.limits.maxItems;
      if (!complete) missing.push('positions_truncated');
      const cash = nativeCash
        .filter(([field]) => Object.hasOwn(funds.data.d, field))
        .map(([field, currency]) => ({
          currency,
          cash: amount(funds.data.d[field]),
          settledCash: null,
          asOf: null,
          semantic: 'source_named_currency_cash_not_csp_available_cash',
        }));
      if (!cash.length) missing.push('native_currency_cash_missing');
      return envelope(
        'moomoo',
        {
          accountId: id,
          summary: funds.data.d,
          sourceAccount: {
            provider: 'MOOMOO',
            sourceAccountId: rawId ?? null,
            securityFirm: account.security_firm,
            enabledMarketCodes: account.enable_market,
            accountType: account.acc_type,
            environment: null,
          },
          cash,
          positions: normalized,
          orders: null,
          executions: null,
          coverage: {
            positionsComplete: complete,
            accountAtomic: false,
            executionsComplete: false,
            historicalLedgerComplete: false,
          },
        },
        {
          asOf: null,
          missing,
          accessMode: 'READ_ONLY',
          complete: false,
          documentation: 'https://open.moomoo.com/api/trading/account/get-positions',
        },
      );
    },
  };
}
