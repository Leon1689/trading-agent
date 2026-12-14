import { SessionAccountListSchema } from '../../contracts/src/account-activity.ts';
import {
  BrokerSummarySourceSchema,
  BrokerAccountsSourceSchema,
  BrokerCashSourceSchema,
  BrokerPositionSourceSchema,
} from '../../contracts/src/broker-source.ts';
import type { ProviderSettings } from '../../contracts/src/provider-settings.ts';
import type { ProviderJson } from '../../contracts/src/read-transport.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { ReadOnlyTransport } from './read-transport.ts';
import {
  reject,
  string,
  decimal,
  rows,
  upstreamObject,
  scrub,
  envelope,
} from './provider-values.ts';
import type { ReadArguments, ProviderRow, ProviderEnvelope } from './provider-values.ts';
import {
  assertIbkrOwner,
  sourceAccount,
  ibkrContractId,
  ibkrInstant,
  ibkrPosition,
  ibkrOrder,
} from './ibkr-read-fields.ts';

/** Read-only gateway snapshots: explicit accounts, no account selection or execution methods. */
export function createBrokerReadAdapter(
  settings: ProviderSettings,
  transport: ReadOnlyTransport,
): {
  broker: (
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ) => Promise<ProviderEnvelope>;
} {
  const get = transport.get.bind(transport);
  async function broker(
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ): Promise<ProviderEnvelope> {
    const connection = settings.ibkr;
    if (!connection) reject('UNCONFIGURED', 'IBKR read-only gateway is not configured', 503);
    if (operation !== 'broker.accounts' && operation !== 'broker.snapshot')
      reject('UNSUPPORTED', 'Only IBKR account reads are implemented', 501);
    if (operation === 'broker.snapshot') {
      const id = string(args.accountId, 'accountId', /^[A-Za-z0-9-]{1,40}$/, 40);
      if (!connection.accountIds.includes(id))
        reject('ACCOUNT_SCOPE', 'Account is outside the configured allowlist', 403);
    }
    const list = BrokerAccountsSourceSchema.safeParse(
      await get('ibkr', '/portfolio/accounts', {}, {}, signal),
    );
    if (!list.success)
      reject('UPSTREAM_SCHEMA', 'Broker account list contains ambiguous identities', 502);
    for (const account of list.data) {
      const owner = sourceAccount(account);
      if (owner && owner !== (account.id ?? account.accountId))
        reject('UPSTREAM_SCHEMA', 'Broker account list aliases are inconsistent', 502);
    }
    const accounts = list.data.filter((account) =>
      connection.accountIds.includes(String(account.id ?? account.accountId)),
    );
    if (operation === 'broker.accounts')
      return envelope(
        'ibkr',
        accounts.map((row) => ({
          accountId: String(row.id ?? row.accountId),
          currency: row.currency ?? null,
          accountType: row.type ?? null,
        })),
        {
          missing: ['hierarchical_subaccounts_not_enumerated', 'source_timestamp'],
          accessMode: 'READ_ONLY',
        },
      );
    const id = string(args.accountId, 'accountId', /^[A-Za-z0-9-]{1,40}$/, 40);
    if (!accounts.some((account) => String(account.id ?? account.accountId) === id))
      reject(
        'ACCOUNT_UNAVAILABLE',
        'Configured account is not available in this gateway session',
        403,
      );
    const summary = upstreamObject(await get('ibkr', `/portfolio/${id}/summary`, {}, {}, signal));
    if (!BrokerSummarySourceSchema.safeParse(summary).success)
      reject('UPSTREAM_SCHEMA', 'Broker account summary is malformed', 502);
    assertIbkrOwner(summary, id);
    const ledger = upstreamObject(await get('ibkr', `/portfolio/${id}/ledger`, {}, {}, signal));
    const cashSource = BrokerCashSourceSchema.safeParse(ledger);
    if (!cashSource.success) reject('UPSTREAM_SCHEMA', 'Broker cash records are malformed', 502);
    assertIbkrOwner(ledger, id);
    for (const [code, row] of Object.entries(cashSource.data)) {
      if (code !== 'BASE' && row.currency != null && row.currency !== code)
        reject('UPSTREAM_SCHEMA', 'Broker cash currency does not match its ledger entry', 502);
    }
    const fundTimes: ProviderRow = {};
    for (const key of ['availablefunds', 'buyingpower']) {
      const row = summary[key];
      if (row && typeof row === 'object' && !Array.isArray(row))
        fundTimes[key] = ibkrInstant(row.timestamp);
    }
    const contracts = new Set<string>();
    const positions: ProviderRow[] = [];
    let complete = false;
    let pages = 0;
    for (let page = 0; page < settings.limits.maxPages; page++) {
      const part = rows(await get('ibkr', `/portfolio/${id}/positions/${page}`, {}, {}, signal));
      if (!BrokerPositionSourceSchema.safeParse(part).success)
        reject('UPSTREAM_SCHEMA', 'Broker position identity fields are malformed', 502);
      pages++;
      assertIbkrOwner(part, id);
      for (const row of part) {
        const position = ibkrPosition(row);
        const contract = position.instrumentId;
        if (contract && contracts.has(contract))
          reject('DUPLICATE_POSITION', 'Overlapping IBKR contract positions', 502);
        if (contract) contracts.add(contract);
        positions.push(position);
      }
      if (part.length < 100) {
        complete = true;
        break;
      }
      // At the exact limit a final empty page can still prove full coverage.
      if (positions.length > settings.limits.maxItems) break;
    }
    if (positions.length > settings.limits.maxItems) complete = false;
    const missing = [
      'non_atomic_snapshot',
      'order_visibility_limited_to_current_brokerage_session',
      'executions_limited_to_gateway_selected_account_and_current_plus_six_previous_days',
      'fees_and_corporate_actions_not_reconstructed',
    ];
    // Broker trading visibility is an observation only. Never switch the broker account here.
    let brokerSession: ProviderRow | null = null;
    try {
      const status = SessionAccountListSchema.safeParse(
        await get('ibkr', '/iserver/accounts', {}, {}, signal),
      );
      if (status.success) {
        const selected = status.data.selectedAccount === id;
        const listed = status.data.accounts.includes(id);
        brokerSession = {
          source: 'IBKR_ISERVER_ACCOUNTS',
          accountId: id,
          listed,
          selected,
          isPaper: selected ? status.data.isPaper : null,
          observedAt: new Date().toISOString(),
        };
        if (!selected) missing.push('ibkr_session_account_not_selected');
      } else missing.push('ibkr_session_unverified');
    } catch (error) {
      if (!(error instanceof ProviderError) || ['ABORTED', 'TIMEOUT'].includes(error.code))
        throw error;
      missing.push('ibkr_session_unavailable:' + error.code);
    }
    let orders: ProviderJson[] | null = null;
    try {
      const response = upstreamObject(
        await get('ibkr', '/iserver/account/orders', { accountId: id }, {}, signal),
      );
      const orderRows = rows(response.orders);
      const owned = orderRows.filter((row) => sourceAccount(row) === id);
      assertIbkrOwner(owned, id);
      orders = owned.slice(0, settings.limits.maxItems).map(ibkrOrder);
      if (response.snapshot !== true) missing.push('orders_not_confirmed_as_snapshot');
      if (orderRows.some((row) => !sourceAccount(row)))
        missing.push('unattributed_orders_excluded');
      if (owned.length > settings.limits.maxItems) missing.push('orders_truncated');
    } catch (error) {
      if (!(error instanceof ProviderError) || ['ABORTED', 'TIMEOUT'].includes(error.code))
        throw error;
      missing.push(`orders_unavailable:${error.code}`);
    }
    let executions: ProviderJson[] | null = null;
    try {
      const response = rows(await get('ibkr', '/iserver/account/trades', {}, {}, signal));
      const owned = response.filter((row) => sourceAccount(row) === id);
      assertIbkrOwner(owned, id);
      executions = owned.slice(0, settings.limits.maxItems).map((row) => ({
        accountId: id,
        orderRef: row.order_ref ?? null,
        executionId: row.execution_id ?? null,
        instrumentId: ibkrContractId(row.conid),
        symbol: row.symbol ?? null,
        side: row.side ?? null,
        quantity: decimal(row.size),
        price: decimal(row.price),
        commission: decimal(row.commission),
        netAmount: decimal(row.net_amount),
        asOf: ibkrInstant(row.trade_time_r),
        currency: row.currency ?? null,
        raw: scrub(row),
      }));
      if (response.some((row) => !sourceAccount(row)))
        missing.push('unattributed_executions_excluded');
      if (owned.length > settings.limits.maxItems) missing.push('executions_truncated');
    } catch (error) {
      if (!(error instanceof ProviderError) || ['ABORTED', 'TIMEOUT'].includes(error.code))
        throw error;
      missing.push(`executions_unavailable:${error.code}`);
    }
    const cash = Object.entries(ledger)
      .filter(([currency]) => currency !== 'BASE')
      .map(([currency, value]) => {
        const entry = upstreamObject(value);
        return {
          currency: entry.currency ?? currency,
          cash: decimal(entry.cashbalance),
          settledCash: decimal(entry.settledcash),
          ...(entry.netliquidationvalue == null
            ? {}
            : { netLiquidation: decimal(entry.netliquidationvalue) }),
          asOf: ibkrInstant(entry.timestamp),
          semantic: 'broker_cash_balance_not_csp_available_cash',
        };
      });
    if (!complete) missing.push('positions_incomplete');
    return envelope(
      'ibkr',
      {
        accountId: id,
        summary: scrub(summary),
        fundTimes,
        brokerSession,
        cash,
        positions: positions.slice(0, settings.limits.maxItems),
        orders,
        executions,
        coverage: {
          positionsComplete: complete,
          positionsPages: pages,
          accountAtomic: false,
          executionsComplete: false,
          historicalLedgerComplete: false,
        },
      },
      {
        asOf: null,
        missing,
        accessMode: 'READ_ONLY',
        environment:
          brokerSession?.selected === true
            ? brokerSession.isPaper === true
              ? 'PAPER'
              : 'LIVE'
            : 'UNKNOWN',
        complete: false,
        documentation: 'https://www.interactivebrokers.com/campus/ibkr-api-page/web-api-trading/',
      },
    );
  }

  return { broker };
}
