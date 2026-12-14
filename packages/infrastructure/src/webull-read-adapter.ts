import { assertSnapshotOwner } from './broker-snapshot-identity.ts';
import { randomUUID } from 'node:crypto';
import {
  WebullAccountsSourceSchema,
  WebullPositionsSourceSchema,
  WebullBalanceSourceSchema,
} from '../../contracts/src/webull-read.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ProviderEnvelope, ReadArguments } from './provider-values.ts';
import { envelope, reject, string } from './provider-values.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import { webullSignature } from './webull-signature.ts';
/** Three signed GET reads. Credential lifecycle and trading capabilities are separate, unimplemented here. */
export function createWebullReadAdapter(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
  key: (reference: string) => string,
): {
  accountIds(): string[];
  broker(operation: string, args: ReadArguments, signal?: AbortSignal): Promise<ProviderEnvelope>;
} {
  const prefix = settings.webull?.environment === 'SANDBOX' ? 'WEBULL-S-' : 'WEBULL-P-';
  return {
    accountIds: () => settings.webull?.accountIds.map((id) => prefix + id) ?? [],
    async broker(operation, args, signal) {
      const config = settings.webull;
      if (!config) reject('UNCONFIGURED', 'Webull read connection is not configured', 503);
      if (!['broker.accounts', 'broker.snapshot'].includes(operation))
        reject('UNSUPPORTED', 'Only Webull account reads are implemented', 501);
      const id =
        operation === 'broker.snapshot'
          ? string(args.accountId, 'accountId', /^WEBULL-[SP]-[A-Za-z0-9-]{1,31}$/, 40)
          : null;
      const rawId = id?.slice(prefix.length);
      if (id && (!id.startsWith(prefix) || !rawId || !config.accountIds.includes(rawId)))
        reject(
          'ACCOUNT_SCOPE',
          'Account is outside the configured Webull environment and allowlist',
          403,
        );
      const source = config.environment === 'SANDBOX' ? 'webull_sandbox' : 'webull';
      const host = config.environment === 'SANDBOX' ? 'api.sandbox.webull.com' : 'api.webull.com';
      const appKey = key(config.appKeyEnv);
      const appSecret = key(config.appSecretEnv);
      const token = config.accessTokenEnv ? key(config.accessTokenEnv) : undefined;
      const read = async (path: string, query: Record<string, string> = {}): Promise<unknown> =>
        transport.get(source, path, query, {}, signal, () => {
          const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
          const nonce = randomUUID().replaceAll('-', '');
          return {
            'x-app-key': appKey,
            'x-timestamp': timestamp,
            'x-signature-algorithm': 'HMAC-SHA256',
            'x-signature-version': '1.0',
            'x-signature-nonce': nonce,
            'x-version': 'v3',
            'x-signature': webullSignature({
              path,
              query,
              appKey,
              appSecret,
              host,
              timestamp,
              nonce,
            }),
            ...(token ? { 'x-access-token': token } : {}),
          };
        });
      const parsed = WebullAccountsSourceSchema.safeParse(await read('/trading/accounts/list'));
      if (!parsed.success)
        reject('UPSTREAM_SCHEMA', 'Webull account identity response is invalid', 502);
      if (new Set(parsed.data.map((row) => row.account_id)).size !== parsed.data.length)
        reject('ACCOUNT_IDENTITY', 'Webull account identity is duplicated', 502);
      const accounts = parsed.data.filter((row) => config.accountIds.includes(row.account_id));
      if (operation === 'broker.accounts')
        return envelope(
          'webull',
          accounts.map((row) => ({
            accountId: prefix + row.account_id,
            currency: null,
            accountType: row.account_type,
          })),
          {
            accessMode: 'READ_ONLY',
            asOf: null,
            missing: [
              'source_timestamp',
              'webull_region_permissions_and_environment_not_independently_verified',
            ],
          },
        );
      const account = accounts.find((row) => row.account_id === rawId);
      if (!account)
        reject(
          'ACCOUNT_UNAVAILABLE',
          'Configured account is not present in the Webull account response',
          403,
        );
      const rawPositions = await read('/trading/assets/positions/list', {
        account_id: account.account_id,
      });
      assertSnapshotOwner(rawPositions, account.account_id);
      const positions = WebullPositionsSourceSchema.safeParse(rawPositions);
      if (!positions.success)
        reject('UPSTREAM_SCHEMA', 'Webull positions response is invalid', 502);
      if (new Set(positions.data.map((row) => row.position_id)).size !== positions.data.length)
        reject('DUPLICATE_POSITION', 'Webull position identities are duplicated', 502);
      const rawBalance = await read('/trading/assets/balances/get', {
        account_id: account.account_id,
      });
      assertSnapshotOwner(rawBalance, account.account_id);
      const balance = WebullBalanceSourceSchema.safeParse(rawBalance);
      if (!balance.success) reject('UPSTREAM_SCHEMA', 'Webull balance response is invalid', 502);
      if (
        new Set(balance.data.account_currency_assets.map((row) => row.currency)).size !==
        balance.data.account_currency_assets.length
      )
        reject('UPSTREAM_SCHEMA', 'Webull per-currency balances are duplicated', 502);
      const positionsComplete = positions.data.length <= settings.limits.maxItems;
      const missing = [
        'source_valuation_timestamp',
        'non_atomic_snapshot',
        'position_market_value_not_reported',
        'position_id_is_not_verified_cross_broker_contract_identity',
        'orders_fills_fees_and_corporate_actions_not_requested',
        'csp_available_cash_and_fx_time_unknown',
        'account_environment_and_region_not_independently_verified',
      ];
      if (!positionsComplete) missing.push('positions_truncated');
      if (!balance.data.account_currency_assets.length)
        missing.push('native_currency_cash_missing');
      const normalized = positions.data.slice(0, settings.limits.maxItems).map((row) => {
        const singleEquity =
          row.instrument_type === 'EQUITY' &&
          (!row.option_strategy || row.option_strategy === 'SINGLE') &&
          (row.legs?.length ?? 0) <= 1;
        if (!singleEquity)
          missing.push(`position:${row.position_id}.quantity_units_and_legs_unresolved`);
        return {
          instrumentId: 'WEBULL-POS-' + row.position_id,
          identityKind: 'SOURCE_POSITION_ID',
          sourcePositionId: row.position_id,
          symbol: row.symbol,
          currency: row.currency,
          assetClass: row.instrument_type === 'EQUITY' ? 'STOCK' : row.instrument_type,
          quantity: singleEquity ? row.quantity : null,
          marketPrice: row.last_price,
          marketValue: null,
          brokerCostBasis: row.cost_price,
          costBasisUnit: 'webull_source_cost_price_basis_not_personal_wheel_cost',
          multiplier: null,
          asOf: null,
          sourceObservation: row,
        };
      });
      const cash = balance.data.account_currency_assets.map((row) => ({
        currency: row.currency,
        cash: row.cash_balance,
        settledCash: row.settled_cash,
        asOf: null,
        sourceObservation: row,
        semantic: 'reported_cash_not_verified_csp_available_cash',
      }));
      return envelope(
        'webull',
        {
          accountId: id,
          summary: balance.data,
          sourceAccount: {
            provider: 'WEBULL',
            sourceAccountId: rawId ?? null,
            configuredEndpoint: config.environment,
            environment: null,
            accountType: account.account_type,
            accountClass: account.account_class ?? null,
          },
          positions: normalized,
          cash,
          orders: null,
          executions: null,
          coverage: {
            positionsComplete,
            accountAtomic: false,
            executionsComplete: false,
            historicalLedgerComplete: false,
          },
        },
        {
          asOf: null,
          missing,
          complete: false,
          accessMode: 'READ_ONLY',
          documentation: 'https://developer.webull.com/apis/docs/reference/account-position/',
        },
      );
    },
  };
}
