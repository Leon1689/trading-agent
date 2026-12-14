import type { BrokerProbe } from './broker-probe.ts';
export interface BrokerReadObservation {
  checks?: BrokerProbe[];
  checkedAt: string;
  source: string;
  mode: 'live' | 'synthetic';
  accountIds: string[];
  configurationKey: string;
}
export interface BrokerReadPolicy {
  id: 'ibkr-read';
  revision: number;
  enabled: boolean;
  observation: BrokerReadObservation | null;
}
export interface BrokerReadConfiguration {
  multiBroker?: boolean;
  configured: boolean;
  mode: 'live' | 'synthetic';
  accountIds: string[];
  configurationKey: string;
}
export interface BrokerReadView {
  revision: number;
  enabled: boolean;
  configured: boolean;
  mode: 'live' | 'synthetic';
  accountIds: string[];
  status: 'DISCONNECTED' | 'ENABLED' | 'UNCONFIGURED';
  lastCheck: Omit<BrokerReadObservation, 'configurationKey'> | null;
  scope: 'IBKR_READ_ONLY' | 'BROKER_READ_ONLY';
  executionManagedSeparately: true;
  gatewayLoginRevoked: false;
}
export function brokerReadView(
  policy: BrokerReadPolicy,
  configuration: BrokerReadConfiguration,
): BrokerReadView {
  const observation =
    policy.observation?.configurationKey === configuration.configurationKey
      ? policy.observation
      : null;
  return {
    revision: policy.revision,
    enabled: policy.enabled,
    configured: configuration.configured,
    mode: configuration.mode,
    accountIds: configuration.accountIds,
    status: !policy.enabled
      ? ('DISCONNECTED' as const)
      : configuration.configured
        ? ('ENABLED' as const)
        : ('UNCONFIGURED' as const),
    lastCheck: observation
      ? {
          ...(observation.checks ? { checks: observation.checks } : {}),
          checkedAt: observation.checkedAt,
          source: observation.source,
          mode: observation.mode,
          accountIds: observation.accountIds,
        }
      : null,
    scope: configuration.multiBroker ? 'BROKER_READ_ONLY' : 'IBKR_READ_ONLY',
    executionManagedSeparately: true as const,
    gatewayLoginRevoked: false as const,
  };
}
