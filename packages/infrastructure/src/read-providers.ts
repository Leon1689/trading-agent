import { readIbkrOptions } from './ibkr-option-research.ts';
import { readLatestFiling } from './sec-latest.ts';
import { isIbkrPaperAccountId } from '../../contracts/src/account-id.ts';
import { SessionAccountListSchema } from '../../contracts/src/account-activity.ts';
import { createAlphaOptions } from './alpha-options.ts';
import { createTaifexOptions } from './taifex-options.ts';
import { createDailyStocks, dailyIndex, dailyTreasury } from './daily-market.ts';
import { readDisclosures, readPolicy } from './public-events.ts';
import { issuerDirectory } from './sec-directory.ts';
import { readSecFilings } from './sec-filings.ts';
import { ProviderRequestSchemas } from '../../contracts/src/provider-request.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import { createRockflowReadAdapter } from './rockflow-read-adapter.ts';
import { createWebullReadAdapter } from './webull-read-adapter.ts';
import type { BrokerReadEntry } from './multi-broker-read.ts';
import { ReadProviderOperationSchema } from '../../contracts/src/provider-operations.ts';
import type { ReadProviderOperation } from '../../contracts/src/provider-operations.ts';
import { createMarketDataAdapters } from './market-data-adapters.ts';
import { createBrokerReadAdapter } from './broker-read-adapter.ts';
import { createMoomooReadAdapter } from './moomoo-read-adapter.ts';
import { createMultiBrokerRead } from './multi-broker-read.ts';
import { createPredictionReadAdapter } from './prediction-read-adapter.ts';
import { ReadOnlyTransport } from './read-transport.ts';
import { resolveConfig, reject, isObject, envelope } from './provider-values.ts';
import type { ProviderEnvelope } from './provider-values.ts';

export interface ReadProviderCapability {
  operation: ReadProviderOperation;
  provider:
    | 'ibkr'
    | 'brokers'
    | 'predict'
    | 'alpaca'
    | 'fmp'
    | 'sec'
    | 'federalreserve'
    | 'alphavantage'
    | 'taifex'
    | 'twse'
    | 'treasury';
  configured: boolean;
  mode: 'live' | 'synthetic';
  access: 'READ_ONLY';
  credentialsValidated: false;
}
export interface ReadProviders {
  secIssuer: ReturnType<typeof issuerDirectory>;
  ibkrOptions(
    accountId: string,
    query: unknown,
    signal?: AbortSignal,
  ): ReturnType<typeof readIbkrOptions>;
  observeIbkrSession(
    accountId: string,
    expectedBase: string,
    signal?: AbortSignal,
  ): Promise<{ accountId: string; listed: boolean; selected: boolean; isPaper: boolean | null }>;
  readAccountIds(): string[];
  capabilities(): ReadProviderCapability[];
  request(
    operation: unknown,
    args?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<ProviderEnvelope<unknown>>;
}

/** Installs only fixed read capabilities. Deployment settings cannot be replaced by request arguments. */
export function createProviders(
  config: unknown = {},
  dependencies: { fetchImpl?: typeof fetch; env?: Record<string, string | undefined> } = {},
): ReadProviders {
  const settings = resolveConfig(config);
  const env = dependencies.env ?? process.env;
  const transport = new ReadOnlyTransport(
    {
      timeoutMs: settings.limits.timeoutMs,
      maxBytes: settings.limits.maxBytes,
      minIntervalMs: settings.limits.minIntervalMs,
      ...(settings.ibkr ? { ibkrBaseUrl: settings.ibkr.baseUrl } : {}),
    },
    { fetchImpl: dependencies.fetchImpl },
  );
  const key = (reference: string): string => {
    const value = env[reference];
    if (typeof value !== 'string' || !value.trim())
      reject('UNCONFIGURED', 'Provider credential is not configured', 503);
    return value;
  };
  const alphaOptions = createAlphaOptions(settings, transport, key);
  const taifexOptions = createTaifexOptions(transport);
  const stockBoard = createDailyStocks(transport);
  const { fmp, options } = createMarketDataAdapters(settings, transport, key);
  const ibkr = createBrokerReadAdapter(settings, transport);
  const moomoo = createMoomooReadAdapter(settings, transport, key);
  const webull = createWebullReadAdapter(settings, transport, key);
  const rockflow = createRockflowReadAdapter(settings, key, dependencies.fetchImpl ?? fetch);
  const entries: BrokerReadEntry[] = [];
  if (settings.rockflow)
    entries.push({ name: 'rockflow', accountIds: rockflow.accountIds(), read: rockflow.broker });
  if (settings.ibkr)
    entries.push({ name: 'ibkr', accountIds: settings.ibkr.accountIds, read: ibkr.broker });
  if (settings.moomoo)
    entries.push({ name: 'moomoo', accountIds: moomoo.accountIds(), read: moomoo.broker });
  if (settings.webull)
    entries.push({ name: 'webull', accountIds: webull.accountIds(), read: webull.broker });
  const broker = createMultiBrokerRead(entries, ibkr.broker);
  const { predict } = createPredictionReadAdapter(settings, transport);
  return {
    secIssuer: issuerDirectory(
      transport,
      settings.mode === 'live' && settings.sec?.enabled === true,
    ),
    ibkrOptions: (accountId, query, signal) =>
      readIbkrOptions(transport, settings, accountId, query, signal),
    // Dedicated, non-dispatchable read. Do not expose other accounts or session identifiers.
    async observeIbkrSession(accountId, expectedBase, signal) {
      if (
        settings.mode !== 'live' ||
        !settings.ibkr ||
        settings.ibkr.baseUrl !== expectedBase ||
        !settings.ibkr.accountIds.includes(accountId) ||
        !isIbkrPaperAccountId(accountId)
      )
        reject('ACCOUNT_SCOPE', 'IBKR read session is outside the configured scope', 403);
      const result = SessionAccountListSchema.safeParse(
        await transport.get('ibkr', '/iserver/accounts', {}, {}, signal),
      );
      if (!result.success)
        reject('UPSTREAM_SCHEMA', 'IBKR session identity could not be verified', 502);
      const selected = result.data.selectedAccount === accountId;
      return {
        accountId,
        listed: result.data.accounts.includes(accountId),
        selected,
        isPaper: selected ? result.data.isPaper : null,
      };
    },
    readAccountIds() {
      if (settings.mode !== 'synthetic')
        return [
          ...(settings.ibkr?.accountIds ?? []),
          ...moomoo.accountIds(),
          ...webull.accountIds(),
          ...rockflow.accountIds(),
        ];
      const snapshot = settings.fixtures['broker.snapshot'];
      const accounts = settings.fixtures['broker.accounts'];
      return [
        ...new Set([
          ...(isObject(snapshot) && typeof snapshot.accountId === 'string'
            ? [snapshot.accountId]
            : []),
          ...(Array.isArray(accounts)
            ? accounts.flatMap((row) =>
                isObject(row) && typeof row.accountId === 'string' ? [row.accountId] : [],
              )
            : []),
        ]),
      ];
    },
    capabilities() {
      return ReadProviderOperationSchema.options.map((operation) => {
        const provider =
          operation === 'market.alphaOptions'
            ? 'alphavantage'
            : operation === 'market.taifexOptions'
              ? 'taifex'
              : operation === 'market.parCurve'
                ? 'treasury'
                : operation === 'market.twseStocks' || operation === 'market.twseIndex'
                  ? 'twse'
                  : operation === 'market.policy'
                    ? 'federalreserve'
                    : operation === 'market.filings' ||
                        operation === 'market.companyBrief' ||
                        operation === 'market.disclosures'
                      ? 'sec'
                      : operation.startsWith('broker.')
                        ? settings.moomoo || settings.webull || settings.rockflow
                          ? 'brokers'
                          : 'ibkr'
                        : operation.startsWith('predict.')
                          ? 'predict'
                          : operation === 'market.options'
                            ? 'alpaca'
                            : 'fmp';
        const configured =
          settings.mode === 'synthetic'
            ? Object.hasOwn(settings.fixtures, operation)
            : provider === 'sec' ||
                provider === 'federalreserve' ||
                provider === 'taifex' ||
                provider === 'twse' ||
                provider === 'treasury'
              ? settings[provider]?.enabled === true
              : provider === 'predict'
                ? settings.predict?.enabled === true
                : provider === 'brokers'
                  ? !!settings.ibkr || !!settings.moomoo || !!settings.webull || !!settings.rockflow
                  : !!settings[provider];
        return {
          operation,
          provider,
          configured,
          mode: settings.mode,
          access: 'READ_ONLY',
          credentialsValidated: false,
        };
      });
    },
    async request(operation, args = {}, { signal } = {}) {
      const parsed = ReadProviderOperationSchema.safeParse(operation);
      if (!parsed.success)
        reject('UNSUPPORTED', 'Operation is not in the read-only provider allowlist', 501);
      const name = parsed.data;
      if (signal?.aborted) reject('ABORTED', 'Provider request was cancelled', 499);
      if (settings.mode === 'synthetic' && !Object.hasOwn(settings.fixtures, name))
        reject('UNCONFIGURED', 'No explicit synthetic fixture for this operation', 503);
      const request = ProviderRequestSchemas[name].safeParse(args);
      if (!request.success) reject('INVALID_INPUT', 'Read operation arguments are invalid', 400);
      const input: Record<string, unknown> = request.data;
      if (settings.mode === 'synthetic') {
        return envelope('explicit_fixture', structuredClone(settings.fixtures[name]), {
          mode: 'synthetic',
          missing: ['not_market_or_account_evidence'],
          request: structuredClone(input),
        });
      }
      if (
        (name === 'market.twseStocks' || name === 'market.twseIndex') &&
        settings.twse?.enabled !== true
      )
        reject('UNCONFIGURED', 'Enable TWSE public data', 503);
      if (name === 'market.taifexOptions' && settings.taifex?.enabled !== true)
        reject('UNCONFIGURED', 'Enable TAIFEX daily options data', 503);
      if (name === 'market.parCurve' && settings.treasury?.enabled !== true)
        reject('UNCONFIGURED', 'Enable daily public par yields', 503);
      if (name === 'market.policy' && settings.federalreserve?.enabled !== true)
        reject('UNCONFIGURED', 'Enable public policy releases in deployment settings.', 503);
      if (
        (name === 'market.filings' ||
          name === 'market.companyBrief' ||
          name === 'market.disclosures') &&
        settings.sec?.enabled !== true
      )
        reject('UNCONFIGURED', 'Enable public SEC filings in deployment settings.', 503);
      const value = await (name === 'market.alphaOptions'
        ? alphaOptions(input, signal)
        : name === 'market.taifexOptions'
          ? taifexOptions(input, signal)
          : name === 'market.twseStocks'
            ? stockBoard(input, signal)
            : name === 'market.twseIndex'
              ? dailyIndex(transport, signal)
              : name === 'market.parCurve'
                ? dailyTreasury(transport, input, signal)
                : name === 'market.policy'
                  ? readPolicy(transport, input, signal)
                  : name === 'market.disclosures'
                    ? readDisclosures(transport, input, signal)
                    : name === 'market.companyBrief'
                      ? readLatestFiling(transport, input, signal)
                      : name === 'market.filings'
                        ? readSecFilings(transport, input, signal)
                        : name.startsWith('broker.')
                          ? broker(name, input, signal)
                          : name.startsWith('predict.')
                            ? predict(name, input, signal)
                            : name === 'market.options'
                              ? options(input, signal)
                              : fmp(name, input, signal));
      if (signal?.aborted) reject('ABORTED', 'Provider request was cancelled', 499);
      if (!matchesProviderResponse(name, input, value))
        reject('UPSTREAM_SCHEMA', 'Read operation response does not match its contract', 502);
      return value;
    },
  };
}
