import { ProviderError } from './provider-error.ts';
export type BrokerName = 'ibkr' | 'rockflow' | 'moomoo' | 'webull';
export interface BrokerProbe {
  broker: BrokerName;
  configured: number;
  matched: number;
  outcome: 'ALL_LISTED' | 'SOME_LISTED' | 'NONE_LISTED' | 'UNAVAILABLE';
  reason: 'AUTHORIZATION' | 'IDENTITY' | 'RESPONSE' | 'READ_FAILED' | null;
}
export function brokerProbe(
  broker: BrokerName,
  configured: number,
  matched: number,
  code?: string,
): BrokerProbe {
  const reason =
    code === undefined
      ? null
      : ['AUTH_REQUIRED', 'ACCESS_DENIED', 'UPSTREAM_AUTH', 'UNCONFIGURED'].includes(code)
        ? 'AUTHORIZATION'
        : ['ACCOUNT_IDENTITY', 'ACCOUNT_SCOPE', 'ACCOUNT_UNAVAILABLE'].includes(code)
          ? 'IDENTITY'
          : ['TOOL_CONTRACT', 'UPSTREAM_SCHEMA', 'RESPONSE_TOO_LARGE'].includes(code)
            ? 'RESPONSE'
            : 'READ_FAILED';
  return {
    broker,
    configured,
    matched,
    outcome: reason
      ? 'UNAVAILABLE'
      : matched === 0
        ? 'NONE_LISTED'
        : matched === configured
          ? 'ALL_LISTED'
          : 'SOME_LISTED',
    reason,
  };
}
/** Declared broker names and counts only. No IDs, credentials or upstream error strings. */
export class BrokerProbeFailure extends ProviderError {
  readonly checks: BrokerProbe[];
  constructor(checks: BrokerProbe[]) {
    super('BROKER_SOURCES_UNAVAILABLE', 'No configured broker account list is available', 502);
    this.checks = checks;
  }
}
