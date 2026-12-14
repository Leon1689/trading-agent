import { MonitorObservationSchema } from '../../contracts/src/strategy-session.ts';
import type { MonitorObservation } from '../../contracts/src/strategy-session.ts';
import { PaperAccountSchema } from '../../contracts/src/ibkr-paper.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { brokerReadView } from '../../domain/src/broker-read-connection.ts';
import type {
  BrokerReadPolicy,
  BrokerReadConfiguration,
  BrokerReadObservation,
} from '../../domain/src/broker-read-connection.ts';
export interface BrokerConnectionContext {
  authority: 'HUMAN_UI';
  allowedScopes: readonly string[];
  signal?: AbortSignal;
}
export interface BrokerConnectionPorts {
  read(): BrokerReadPolicy;
  observeSession?(
    accountId: string,
    expectedBase: string,
    signal?: AbortSignal,
  ): Promise<MonitorObservation>;
  save(policy: Omit<BrokerReadPolicy, 'id' | 'revision'>, revision: number): BrokerReadPolicy;
  configuration(): BrokerReadConfiguration;
  probe(
    signal?: AbortSignal,
  ): Promise<Omit<BrokerReadObservation, 'configurationKey' | 'checkedAt'>>;
  abortReads(): void;
  now(): number;
  transaction<T>(work: () => T): T;
  audit(value: object): void;
}
export class BrokerReadConnectionService {
  private readonly ports: BrokerConnectionPorts;
  constructor(ports: BrokerConnectionPorts) {
    this.ports = ports;
  }
  private human(context: BrokerConnectionContext): void {
    context.signal?.throwIfAborted();
    if (context.authority !== 'HUMAN_UI' || !context.allowedScopes.includes('broker'))
      throw new TradingError('BROKER_CONNECTION_SCOPE', '请本人允许查看并管理券商只读连接。', 403);
  }
  read(context: BrokerConnectionContext): ReturnType<typeof brokerReadView> {
    this.human(context);
    return brokerReadView(this.ports.read(), this.ports.configuration());
  }
  async observeSession(
    accountId: string,
    expectedBase: string,
    context: BrokerConnectionContext,
  ): Promise<{ observation: MonitorObservation; readRevision: number }> {
    this.human(context);
    if (
      !this.ports.observeSession ||
      !PaperAccountSchema.safeParse(accountId).success ||
      !context.allowedScopes.includes('trade') ||
      !context.allowedScopes.includes('portfolio')
    )
      throw new TradingError('BROKER_CONNECTION_SCOPE', '需要独立允许监控账户核验。', 403);
    const before = this.ports.read();
    if (!before.enabled)
      throw new TradingError('BROKER_READ_DISCONNECTED', '券商只读连接已断开。', 409);
    const observed = await this.ports.observeSession(accountId, expectedBase, context.signal);
    this.human(context);
    const current = this.ports.read();
    if (!current.enabled || current.revision !== before.revision)
      throw new TradingError('BROKER_CONNECTION_CHANGED', '只读连接已改变。', 409);
    return { observation: MonitorObservationSchema.parse(observed), readRevision: before.revision };
  }
  private check(
    input: { revision: number; humanReviewed: true },
    context: BrokerConnectionContext,
  ): BrokerReadPolicy {
    this.human(context);
    if (input.humanReviewed !== true)
      throw new TradingError('CONFIRMATION_REQUIRED', '请核对只读连接的操作范围。', 400);
    const current = this.ports.read();
    if (current.revision !== input.revision)
      throw new TradingError('BROKER_CONNECTION_CHANGED', '只读连接状态已改变，请刷新。', 409);
    return current;
  }
  disconnect(
    input: { revision: number; humanReviewed: true },
    context: BrokerConnectionContext,
  ): ReturnType<typeof brokerReadView> {
    const result = this.ports.transaction(() => {
      const current = this.check(input, context);
      const saved = this.ports.save(
        { enabled: false, observation: current.observation },
        current.revision,
      );
      this.ports.audit({
        operation: 'broker.read.disconnected',
        revision: saved.revision,
        actor: 'human',
        executionChanged: false,
      });
      return brokerReadView(saved, this.ports.configuration());
    });
    this.ports.abortReads();
    return result;
  }
  async connect(
    input: { revision: number; humanReviewed: true },
    context: BrokerConnectionContext,
  ): Promise<ReturnType<typeof brokerReadView>> {
    this.check(input, context);
    const configuration = this.ports.configuration();
    if (!configuration.configured || configuration.accountIds.length === 0)
      throw new TradingError(
        'BROKER_CONNECTION_UNCONFIGURED',
        '请先配置券商只读来源与账户白名单。',
        409,
      );
    // Probe outside the transaction and without temporarily opening the normal read gate.
    const observed = await this.ports.probe(context.signal);
    this.human(context);
    const ids = observed.accountIds.filter((id) => configuration.accountIds.includes(id));
    if (
      (observed.checks !== undefined &&
        (ids.length !== observed.accountIds.length ||
          observed.checks.reduce((n, row) => n + row.configured, 0) !==
            configuration.accountIds.length)) ||
      observed.mode !== configuration.mode ||
      ids.length === 0 ||
      new Set(observed.accountIds).size !== observed.accountIds.length
    )
      throw new TradingError('BROKER_CONNECTION_IDENTITY', '未核对到唯一且在白名单内的账户。', 502);
    return this.ports.transaction(() => {
      const current = this.check(input, context);
      const latest = this.ports.configuration();
      if (latest.configurationKey !== configuration.configurationKey)
        throw new TradingError('BROKER_CONNECTION_CHANGED', '只读配置已改变，请重新核对。', 409);
      const saved = this.ports.save(
        {
          enabled: true,
          observation: {
            ...observed,
            accountIds: ids,
            checkedAt: new Date(this.ports.now()).toISOString(),
            configurationKey: configuration.configurationKey,
          },
        },
        current.revision,
      );
      this.ports.audit({
        operation: 'broker.read.connected',
        revision: saved.revision,
        actor: 'human',
        mode: observed.mode,
        accountCount: ids.length,
        ...(observed.checks
          ? {
              sourceCount: observed.checks.length,
              incompleteSources: observed.checks.filter((r) => r.outcome !== 'ALL_LISTED').length,
            }
          : {}),
        executionChanged: false,
      });
      return brokerReadView(saved, latest);
    });
  }
}
