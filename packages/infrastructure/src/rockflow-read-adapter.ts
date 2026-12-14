import { RockflowCashSchema, RockflowPositionSchema } from '../../contracts/src/rockflow-read.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ProviderEnvelope, ReadArguments } from './provider-values.ts';
import { envelope, reject } from './provider-values.ts';
import { createRockflowReader, readRockflowField } from './rockflow-mcp.ts';

function mapFields(row: unknown, bindings: Record<string, string[]>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(bindings).map(([key, path]) => [key, readRockflowField(row, path)]),
  );
}
function unique<T>(values: T[], get: (item: T) => string): void {
  if (new Set(values.map(get)).size !== values.length)
    reject('UPSTREAM_SCHEMA', 'RockFlow records contain duplicate identities', 502);
}
/** A dedicated PAPER-only bridge, never an MCP tool source for the agent. */
export function createRockflowReadAdapter(
  settings: ProviderSettings,
  key: (reference: string) => string,
  fetchImpl: typeof fetch,
): {
  accountIds(): string[];
  broker(operation: string, args: ReadArguments, signal?: AbortSignal): Promise<ProviderEnvelope>;
} {
  const config = settings.rockflow;
  const accountId = config ? 'ROCKFLOW-S-' + config.accountId : null;
  const read = createRockflowReader(settings.limits, fetchImpl);
  return {
    accountIds: () => (accountId ? [accountId] : []),
    async broker(operation, args, signal) {
      if (!config || !accountId) reject('UNCONFIGURED', 'RockFlow read is not configured', 503);
      if (!['broker.accounts', 'broker.snapshot'].includes(operation))
        reject('UNSUPPORTED', 'Only RockFlow account reads are supported', 501);
      const snapshot = operation === 'broker.snapshot';
      if (snapshot && args.accountId !== accountId)
        reject('ACCOUNT_SCOPE', 'Outside the RockFlow PAPER allowlist', 403);
      const { positions: items, cash: rows } = await read(
        config,
        key(config.accessTokenEnv),
        snapshot,
        signal,
      );
      const missing = ['source_timestamp', 'rockflow_paper_reported_grant_and_region_unverified'];
      if (!snapshot)
        return envelope('rockflow', [{ accountId, accountType: 'PAPER', currency: null }], {
          accessMode: 'READ_ONLY',
          complete: false,
          missing,
        });
      const positions = items.map((item) => {
        const parsed = RockflowPositionSchema.safeParse(mapFields(item, config.bindings.position));
        if (!parsed.success) reject('UPSTREAM_SCHEMA', 'RockFlow position binding is invalid', 502);
        const { id, symbol, currency, assetClass, quantity } = parsed.data;
        const equity = assetClass === 'STOCK' || assetClass === 'EQUITY';
        return {
          instrumentId: 'ROCKFLOW-POS-' + id,
          identityKind: 'SOURCE_POSITION_ID',
          sourcePositionId: id,
          symbol,
          currency,
          assetClass: equity ? 'STOCK' : assetClass,
          quantity: equity ? quantity : null,
          sourceQuantity: quantity,
          marketValue: null,
          marketPrice: null,
          brokerCostBasis: null,
          multiplier: null,
          asOf: null,
        };
      });
      const cash = rows.map((item) => {
        const parsed = RockflowCashSchema.safeParse(mapFields(item, config.bindings.cash));
        if (!parsed.success) reject('UPSTREAM_SCHEMA', 'RockFlow cash binding is invalid', 502);
        return {
          currency: parsed.data.currency,
          cash: parsed.data.amount,
          settledCash: null,
          asOf: null,
          semantic: 'reported_cash_not_verified_csp_available_cash',
        };
      });
      unique(positions, (row) => row.instrumentId);
      unique(cash, (row) => row.currency);
      missing.push(
        'non_atomic_snapshot',
        'source_valuation_timestamp',
        'position_market_value_not_reported',
        'position_id_is_not_verified_cross_broker_contract_identity',
        'orders_fills_fees_and_corporate_actions_not_requested',
        'csp_available_cash_and_fx_time_unknown',
        'rockflow_collection_completeness_unknown',
      );
      if (positions.some((p) => p.quantity === null))
        missing.push('rockflow_contract_units_and_legs_unknown');
      if (!cash.length) missing.push('native_currency_cash_missing');
      return envelope(
        'rockflow',
        {
          accountId,
          summary: {},
          sourceAccount: {
            provider: 'ROCKFLOW',
            sourceAccountId: config.accountId,
            reportedEnvironment: 'PAPER',
            environment: null,
            reviewedCatalogSha256: config.reviewedCatalogSha256,
          },
          positions,
          cash,
          orders: null,
          executions: null,
          coverage: {
            positionsComplete: false,
            accountAtomic: false,
            executionsComplete: false,
            historicalLedgerComplete: false,
          },
        },
        {
          missing,
          accessMode: 'READ_ONLY',
          complete: false,
          documentation: 'https://rockflow.ai/zh-Hans/mcp',
        },
      );
    },
  };
}
