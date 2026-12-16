import type { ReadProviders } from './read-providers.ts';
import { AccountSessionEvidenceSchema } from '../../contracts/src/account-activity.ts';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BrokerReadConnectionService } from '../../application/src/broker-read-connection.ts';
import { BrokerReadPolicySchema } from '../../contracts/src/broker-read-connection.ts';
import { accountIdSchema, brokerAccountListSchema } from '../../contracts/src/accounts.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type {
  BrokerReadConfiguration,
  BrokerReadPolicy,
} from '../../domain/src/broker-read-connection.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import type { ServiceReadPort } from './service-composition-types.ts';

interface Store {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(value: object): void;
}
interface Provider extends ServiceReadPort {
  ibkrOptions?: ReadProviders['ibkrOptions'];
  secIssuer?: ReadProviders['secIssuer'];
  observeIbkrSession?: ReadProviders['observeIbkrSession'];
  capabilities(): unknown;
}
export interface BrokerReadConnectionAdapter {
  guardBrokerRead<T>(signal: AbortSignal, work: (active: AbortSignal) => Promise<T>): Promise<T>;
  control: BrokerReadConnectionService;
  providers: Provider;
  close(): void;
}
const accounts = z
  .array(accountIdSchema)
  .max(10000)
  .refine((ids) => new Set(ids).size === ids.length);
const changed = (): TradingError =>
  new TradingError('BROKER_CONNECTION_CHANGED', '只读连接已改变，旧请求结果已丢弃。', 409);

/** All broker reads share the persisted gate; execution gateways remain separate ports. */
export function createBrokerReadConnectionAdapter(input: {
  store: Store;
  raw: Provider;
  settings: DeploymentConfiguration['providers'];
  now: () => number;
}): BrokerReadConnectionAdapter {
  const { store, raw, settings, now } = input;
  const active = new Set<AbortController>();
  let closed = false;
  const read = (): BrokerReadPolicy => {
    const value = store.get('brokerReadConnection', 'ibkr-read');
    if (value === null) return { id: 'ibkr-read', revision: 0, enabled: true, observation: null };
    const parsed = BrokerReadPolicySchema.safeParse(value);
    if (!parsed.success)
      throw new TradingError(
        'BROKER_CONNECTION_INVALID',
        '只读连接记录无效，请保留原记录并核对。',
        409,
      );
    return parsed.data;
  };
  const configuration = (): BrokerReadConfiguration => {
    const parsed = accounts.safeParse(raw.readAccountIds?.() ?? settings.ibkr?.accountIds ?? []);
    if (!parsed.success)
      throw new TradingError('BROKER_CONNECTION_INVALID', '只读账户白名单无效。', 409);
    const mode = settings.mode;
    const configured =
      mode === 'synthetic'
        ? Object.hasOwn(settings.fixtures, 'broker.accounts')
        : !!settings.ibkr || !!settings.moomoo || !!settings.webull || !!settings.rockflow;
    const accountIds = parsed.data;
    const configurationKey = createHash('sha256')
      .update(
        JSON.stringify({
          mode,
          configured,
          baseUrl: settings.ibkr?.baseUrl ?? null,
          ...(settings.ibkr?.paperOnly ? { paperOnly: true } : {}),
          ...(settings.moomoo ? { moomoo: settings.moomoo } : {}),
          ...(settings.webull ? { webull: settings.webull } : {}),
          ...(settings.rockflow ? { rockflow: settings.rockflow } : {}),
          accountIds: [...accountIds].sort(),
        }),
      )
      .digest('hex');
    return {
      mode,
      configured,
      accountIds,
      configurationKey,
      multiBroker: !!settings.moomoo || !!settings.webull || !!settings.rockflow,
    };
  };
  const abortReads = (): void => {
    for (const controller of active) controller.abort(changed());
  };
  const ensureOpen = (): void => {
    if (closed) throw new TradingError('ABORTED', '只读连接宿主已关闭。', 499);
  };
  const call = async <T>(
    signal: AbortSignal | undefined,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    ensureOpen();
    const controller = new AbortController();
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    combined.throwIfAborted();
    active.add(controller);
    try {
      const result = await work(combined);
      combined.throwIfAborted();
      ensureOpen();
      return result;
    } catch (error) {
      // Preserve the selection or policy change instead of a generic transport timeout.
      combined.throwIfAborted();
      throw error;
    } finally {
      active.delete(controller);
    }
  };
  const gated = async <T>(
    signal: AbortSignal | undefined,
    work: (activeSignal: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    ensureOpen();
    const policy = read();
    if (!policy.enabled)
      throw new TradingError(
        'BROKER_READ_DISCONNECTED',
        '券商只读连接已断开，请本人在设置中重新连接。',
        409,
      );
    const key = configuration().configurationKey;
    const result = await call(signal, work);
    const current = read();
    if (
      !current.enabled ||
      current.revision !== policy.revision ||
      configuration().configurationKey !== key
    )
      throw changed();
    return result;
  };
  const control = new BrokerReadConnectionService({
    async observeSession(accountId, expectedBase, signal) {
      return gated(signal, async (activeSignal) => {
        const live = raw.observeIbkrSession;
        if (settings.mode === 'synthetic')
          return { source: 'LOCAL', observedAt: null, status: 'SYNTHETIC' } as const;
        if (
          !settings.ibkr ||
          !live ||
          !settings.ibkr.accountIds.includes(accountId) ||
          !configuration().accountIds.includes(accountId)
        )
          return { source: 'LOCAL', observedAt: null, status: 'READ_UNCONFIGURED' } as const;
        if (settings.ibkr.baseUrl !== expectedBase)
          return { source: 'LOCAL', observedAt: null, status: 'GATEWAY_MISMATCH' } as const;
        const result = await live.call(raw, accountId, expectedBase, activeSignal);
        const row = AccountSessionEvidenceSchema.safeParse({
          ...result,
          source: 'IBKR_ISERVER_ACCOUNTS',
          observedAt: new Date(now()).toISOString(),
        });
        if (!row.success || row.data.accountId !== accountId)
          throw new TradingError('BROKER_CONNECTION_IDENTITY', '无法核对本次账户身份。', 502);
        const { listed, selected, isPaper, source, observedAt } = row.data;
        return {
          source,
          observedAt,
          status: !listed
            ? 'NOT_LISTED'
            : !selected
              ? 'NOT_SELECTED'
              : isPaper
                ? 'PAPER_REPORTED'
                : 'NOT_PAPER',
        } as const;
      });
    },
    read,
    save: (value, revision) =>
      BrokerReadPolicySchema.parse(store.put('brokerReadConnection', 'ibkr-read', value, revision)),
    configuration,
    async probe(signal) {
      return call(signal, async (combined) => {
        const value = brokerAccountListSchema.safeParse(
          await raw.request('broker.accounts', {}, { signal: combined }),
        );
        if (!value.success)
          throw new TradingError('BROKER_CONNECTION_IDENTITY', '券商只读账户响应无法核对。', 502);
        return {
          ...(value.data.checks ? { checks: value.data.checks } : {}),
          source: value.data.source,
          mode: value.data.mode,
          accountIds: value.data.data.map((row) => row.accountId),
        };
      });
    },
    abortReads,
    now,
    transaction: (work) => store.transaction(work),
    audit: (value) => store.append(value),
  });
  const optionReader = raw.ibkrOptions?.bind(raw);
  const issuer = raw.secIssuer?.bind(raw);
  return {
    control,
    guardBrokerRead: gated,
    providers: {
      capabilities: () => raw.capabilities(),
      ...(optionReader
        ? {
            ibkrOptions: (accountId: string, query: unknown, signal?: AbortSignal) =>
              gated(signal, (active) => optionReader(accountId, query, active)),
          }
        : {}),
      ...(issuer
        ? {
            secIssuer: (symbol: string, signal?: AbortSignal) => {
              ensureOpen();
              return issuer(symbol, signal);
            },
          }
        : {}),
      readAccountIds: () => {
        ensureOpen();
        return read().enabled ? configuration().accountIds : [];
      },
      async request(operation, args, options) {
        ensureOpen();
        if (!operation.startsWith('broker.')) return raw.request(operation, args, options);
        return gated(options?.signal, (signal) => raw.request(operation, args, { signal }));
      },
    },
    close() {
      closed = true;
      abortReads();
    },
  };
}
