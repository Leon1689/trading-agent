import { conflictingActivity } from '../../application/src/account-activity.ts';
import { conflict } from '../../domain/src/order-observation.ts';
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
  instant,
  rows,
  upstreamObject,
  scrub,
  envelope,
  isObject,
} from './provider-values.ts';
import type { ReadArguments, ProviderRow, ProviderEnvelope } from './provider-values.ts';

function sourceAccount(row: ProviderRow, kind?: 'EXECUTION'): string | null {
  const ids = [
    row.account,
    row.acct,
    row.accountId,
    row.acctId,
    row.acctcode,
    row.accountCode,
    row.account_id,
    row.order_clearing_account,
  ].filter((x) => x != null);
  if (!ids.length) return null;
  const id = ids[0];
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,40}$/.test(id) || ids.some((x) => x !== id))
    reject('UPSTREAM_SCHEMA', 'Broker row account aliases are inconsistent', 502);
  // The clearing account can attribute an order but does not establish execution ownership.
  if (kind === 'EXECUTION' && ids.length === 1 && row.order_clearing_account != null) return null;
  return id;
}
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
  // Account shape alone never proves a paper session. Do not select or replace a session.
  async function requirePaperSelection(expected: string, signal?: AbortSignal): Promise<void> {
    let parsed;
    try {
      parsed = SessionAccountListSchema.safeParse(
        await get('ibkr', '/iserver/accounts', {}, {}, signal),
      );
    } catch (error) {
      if (error instanceof ProviderError && ['AUTH_REQUIRED', 'ACCESS_DENIED'].includes(error.code))
        reject(
          'IBKR_PAPER_SESSION_REQUIRED',
          '请在本机网关登录并选中已配置的 IBKR 模拟账户。',
          403,
        );
      throw error;
    }
    if (
      !parsed.success ||
      !parsed.data.isPaper ||
      parsed.data.accounts.length !== 1 ||
      parsed.data.selectedAccount !== expected
    )
      reject('IBKR_PAPER_SESSION_REQUIRED', '未能确认指定的 IBKR 模拟账户，已停止本次读取。', 403);
  }
  async function broker(
    operation: string,
    args: ReadArguments,
    signal?: AbortSignal,
  ): Promise<ProviderEnvelope> {
    const connection = settings.ibkr;
    if (!connection) reject('UNCONFIGURED', 'IBKR read-only gateway is not configured', 503);
    if (operation === 'broker.snapshot') {
      const id = string(args.accountId, 'accountId', /^[A-Za-z0-9-]{1,40}$/, 40);
      if (!connection.accountIds.includes(id))
        reject('ACCOUNT_SCOPE', 'Account is outside the configured allowlist', 403);
    }
    const paper = connection.paperOnly === true;
    if (paper) {
      const id = connection.accountIds[0];
      if (!id || connection.accountIds.length !== 1)
        reject('INVALID_CONFIG', 'PAPER-only reads require one configured account.');
      await requirePaperSelection(id, signal);
    }
    const list = BrokerAccountsSourceSchema.safeParse(
      await get('ibkr', '/portfolio/accounts', {}, {}, signal),
    );
    if (!list.success)
      reject('UPSTREAM_SCHEMA', 'Broker account list contains ambiguous identities', 502);
    for (const row of list.data) {
      const owner = sourceAccount(row);
      if (owner !== null && owner !== (row.id ?? row.accountId))
        reject('UPSTREAM_SCHEMA', 'Broker account list contains conflicting owners', 502);
    }
    const accounts = list.data.filter((account) =>
      connection.accountIds.includes(String(account.id ?? account.accountId)),
    );
    if (paper && (accounts.length !== 1 || list.data.length !== 1))
      reject('ACCOUNT_UNAVAILABLE', '当前账户列表未能唯一匹配已配置的 IBKR 模拟账户。', 403);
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
    const ledger = upstreamObject(await get('ibkr', `/portfolio/${id}/ledger`, {}, {}, signal));
    if (
      !BrokerSummarySourceSchema.safeParse(summary).success ||
      !BrokerCashSourceSchema.safeParse(ledger).success
    )
      reject('UPSTREAM_SCHEMA', 'Broker account identity fields are malformed', 502);
    const reportedAccount = isObject(summary.accountcode) ? summary.accountcode.value : undefined;
    if (reportedAccount && reportedAccount !== id)
      reject('UPSTREAM_SCHEMA', 'Broker summary account does not match requested scope', 502);
    if (
      Object.entries(ledger).some(([key, value]) => {
        const entry = upstreamObject(value);
        const owner = sourceAccount(entry);
        return (
          (owner !== null && owner !== id) ||
          (key !== 'BASE' && entry.currency != null && entry.currency !== key)
        );
      })
    )
      reject('UPSTREAM_SCHEMA', 'Broker cash account does not match requested scope', 502);
    const fundTimes: ProviderRow = {};
    for (const key of ['availablefunds', 'buyingpower']) {
      const row = summary[key];
      if (!isObject(row)) continue;
      const owner = sourceAccount(upstreamObject(row));
      if (owner !== null && owner !== id)
        reject('UPSTREAM_SCHEMA', 'Account summary metric identity mismatch', 502);
      fundTimes[key] = instant(row.timestamp);
    }
    const positions: ProviderRow[] = [];
    // Pages are independent observations. Never count an overlapping position twice.
    const instruments = new Set<string>();
    let complete = false;
    let pages = 0;
    for (let page = 0; page < settings.limits.maxPages; page++) {
      const part = rows(await get('ibkr', `/portfolio/${id}/positions/${page}`, {}, {}, signal));
      if (part.length > 100 || !BrokerPositionSourceSchema.safeParse(part).success)
        reject('UPSTREAM_SCHEMA', 'Broker position identity fields are malformed', 502);
      pages++;
      if (part.some((row) => (sourceAccount(row) ?? id) !== id))
        reject('UPSTREAM_SCHEMA', 'Broker position account does not match requested scope', 502);
      for (const row of part) {
        if (row.conid == null) continue;
        const contract = String(row.conid);
        if (
          (typeof row.conid !== 'number' && typeof row.conid !== 'string') ||
          !/^[1-9]\d{0,15}$/.test(contract) ||
          conflict([row.instrumentId], contract) ||
          instruments.has(contract)
        )
          reject('UPSTREAM_SCHEMA', 'Broker position pages have ambiguous instruments', 502);
        instruments.add(contract);
      }
      positions.push(...part);
      if (part.length < 100) {
        complete = true;
        break;
      }
      if (positions.length >= settings.limits.maxItems) break;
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
    let sessionAccounts = new Set<string>();
    // The local allowlist can be narrower than both gateway account lists.
    let selectionRequired = connection.accountIds.length > 1 || list.data.length > 1;
    try {
      const identity = await get('ibkr', '/iserver/accounts', {}, {}, signal);
      const visible = isObject(identity) ? identity.accounts : identity;
      const selected = isObject(identity) ? identity.selectedAccount : null;
      if (selected != null && selected !== id) selectionRequired = true;
      if (Array.isArray(visible)) {
        const first = visible[0];
        if (
          visible.length !== 1 ||
          (isObject(first) ? (first.id ?? first.accountId) : first) !== id
        )
          selectionRequired = true;
      }
      const status = SessionAccountListSchema.safeParse(identity);
      if (status.success && (!paper || status.data.accounts.length === 1)) {
        sessionAccounts = new Set(status.data.accounts);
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
    if (paper && (!brokerSession?.selected || brokerSession.isPaper !== true))
      reject('IBKR_PAPER_SESSION_REQUIRED', '读取期间模拟会话已变化，已丢弃本次数据。', 403);
    // Activity endpoints use the gateway selection, unlike the account-specific portfolio paths.
    const readActivity = brokerSession?.selected === true || (!selectionRequired && !brokerSession);
    let orders: ProviderJson[] | null = null;
    let executions: ProviderJson[] | null = null;
    if (!readActivity) missing.push('orders_and_fills_not_requested');
    if (readActivity) {
      try {
        let response = upstreamObject(
          await get('ibkr', '/iserver/account/orders', { accountId: id }, {}, signal),
        );
        let orderRows = rows(response.orders);
        // IBKR may first return an empty, non-snapshot response. Re-read it once,
        // without clearing the order cache or discarding any observed order.
        if (paper && response.snapshot !== true && !orderRows.length) {
          response = upstreamObject(
            await get(
              'ibkr',
              '/iserver/account/orders',
              { accountId: id, force: false },
              {},
              signal,
            ),
          );
          orderRows = rows(response.orders);
        }
        const owned = orderRows.filter((row) => sourceAccount(row) === id);
        if (conflictingActivity(owned, 'orders'))
          reject('UPSTREAM_SCHEMA', 'Broker order fields disagree', 502);
        orders = owned.slice(0, settings.limits.maxItems).map((row) => ({
          ...upstreamObject(scrub(row)),
          asOf: instant(row.lastExecutionTime_r ?? row.asOf),
        }));
        if (response.snapshot !== true) missing.push('orders_not_confirmed_as_snapshot');
        if (orderRows.some((row) => !sourceAccount(row)))
          missing.push('unattributed_orders_excluded');
        // A full gateway page has no continuation token, even if local filtering leaves one order.
        if (orderRows.length >= 1000 || owned.length > settings.limits.maxItems)
          missing.push('orders_truncated');
      } catch (error) {
        if (!(error instanceof ProviderError) || ['ABORTED', 'TIMEOUT'].includes(error.code))
          throw error;
        missing.push(`orders_unavailable:${error.code}`);
      }
      try {
        const response = rows(
          await get('ibkr', '/iserver/account/trades', paper ? { days: 7 } : {}, {}, signal),
        );
        const owned = response.filter((row) => sourceAccount(row, 'EXECUTION') === id);
        if (conflictingActivity(owned, 'executions'))
          reject('UPSTREAM_SCHEMA', 'Broker execution fields disagree', 502);
        executions = owned.slice(0, settings.limits.maxItems).map((row) => ({
          accountId: id,
          orderRef: row.order_ref ?? null,
          executionId: row.execution_id ?? null,
          instrumentId: row.conid == null ? null : String(row.conid),
          symbol: row.symbol ?? null,
          side: row.side ?? null,
          quantity: decimal(row.size),
          price: decimal(row.price),
          commission: decimal(row.commission),
          netAmount: decimal(row.net_amount),
          asOf: instant(row.trade_time_r),
          currency: row.currency ?? null,
          raw: scrub(row),
        }));
        if (response.some((row) => !sourceAccount(row, 'EXECUTION')))
          missing.push('unattributed_executions_excluded');
        if (owned.length > settings.limits.maxItems) missing.push('executions_truncated');
      } catch (error) {
        if (!(error instanceof ProviderError) || ['ABORTED', 'TIMEOUT'].includes(error.code))
          throw error;
        missing.push(`executions_unavailable:${error.code}`);
      }
    }
    if (paper) {
      await requirePaperSelection(id, signal);
      if (brokerSession) brokerSession.observedAt = new Date().toISOString();
    } else if (brokerSession?.selected) {
      const after = SessionAccountListSchema.safeParse(
        await get('ibkr', '/iserver/accounts', {}, {}, signal),
      );
      if (
        !after.success ||
        after.data.selectedAccount !== id ||
        after.data.accounts.length !== sessionAccounts.size ||
        after.data.accounts.some((account) => !sessionAccounts.has(account)) ||
        after.data.isPaper !== brokerSession.isPaper
      )
        reject('IBKR_SESSION_CHANGED', '读取期间网关账户或环境已变化，请重新核对。', 409);
      brokerSession.observedAt = new Date().toISOString();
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
          asOf: instant(entry.timestamp),
          semantic: 'broker_cash_balance_not_csp_available_cash',
        };
      });
    const normalizedPositions = positions.slice(0, settings.limits.maxItems).map((row) => ({
      instrumentId: row.conid == null ? null : String(row.conid),
      symbol: row.ticker ?? row.contractDesc ?? null,
      quantity: decimal(row.position),
      currency: row.currency ?? null,
      brokerCostBasis: decimal(row.avgCost),
      costBasisUnit: 'broker_avgCost_native',
      averagePrice: decimal(row.avgPrice),
      marketPrice: decimal(row.mktPrice),
      marketValue: decimal(row.mktValue),
      ...(row.asOf == null ? {} : { asOf: instant(row.asOf) }),
      assetClass: row.assetClass ?? null,
      multiplier: decimal(row.multiplier),
      expiration: row.expiry ?? null,
      strike: decimal(row.strike),
      right: row.putOrCall ?? null,
      exerciseStyle: row.exerciseStyle ?? null,
      raw: scrub(row),
    }));
    if (!complete) missing.push('positions_incomplete');
    return envelope(
      'ibkr',
      {
        accountId: id,
        summary: scrub(summary),
        fundTimes,
        brokerSession,
        cash,
        positions: normalizedPositions,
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
