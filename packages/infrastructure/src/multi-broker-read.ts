import { brokerAccountListSchema } from '../../contracts/src/accounts.ts';
import { brokerProbe, BrokerProbeFailure } from '../../domain/src/broker-probe.ts';
import type { BrokerName, BrokerProbe } from '../../domain/src/broker-probe.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import type { ProviderEnvelope, ReadArguments, ProviderRow } from './provider-values.ts';
import { envelope, isObject, reject, string } from './provider-values.ts';
type BrokerRead = (
  operation: string,
  args: ReadArguments,
  signal?: AbortSignal,
) => Promise<ProviderEnvelope>;
export interface BrokerReadEntry {
  name: BrokerName;
  accountIds: readonly string[];
  read: BrokerRead;
}
/** Routes only configured identities. Failed sources never supply another source's snapshot. */
export function createMultiBrokerRead(
  entries: readonly BrokerReadEntry[],
  unconfigured: BrokerRead,
): BrokerRead {
  const identities = entries.flatMap((entry) => entry.accountIds);
  if (
    new Set(identities).size !== identities.length ||
    new Set(entries.map((e) => e.name)).size !== entries.length ||
    entries.some((e) => !e.accountIds.length)
  )
    reject('INVALID_CONFIG', 'Broker identities or account namespaces overlap');
  if (!entries.length) return unconfigured;
  return async (operation, args, signal) => {
    if (operation === 'broker.snapshot') {
      const id = string(args.accountId, 'accountId', /^[A-Za-z0-9-]{1,40}$/, 40);
      const entry = entries.find((item) => item.accountIds.includes(id));
      if (!entry) reject('ACCOUNT_SCOPE', 'Account is outside configured broker allowlists', 403);
      const value = await entry.read(operation, args, signal);
      if (
        value.source !== entry.name ||
        value.mode !== 'live' ||
        value.accessMode !== 'READ_ONLY' ||
        !isObject(value.data) ||
        value.data.accountId !== id
      )
        reject(
          'ACCOUNT_IDENTITY',
          'Broker snapshot source does not match the selected account',
          502,
        );
      return value;
    }
    if (operation !== 'broker.accounts')
      reject('UNSUPPORTED', 'Only broker account reads are implemented', 501);
    const data: ProviderRow[] = [];
    const missing: string[] = [];
    const checks: BrokerProbe[] = [];
    for (const { name, read, accountIds } of entries) {
      if (signal?.aborted) reject('ABORTED', 'Broker listing was cancelled', 499);
      try {
        const response = await read(operation, args, signal);
        const parsed = brokerAccountListSchema.safeParse(response);
        if (!parsed.success) reject('UPSTREAM_SCHEMA', 'Broker account list is invalid', 502);
        const value = parsed.data;
        const ids = value.data.map((row) => row.accountId);
        const allowed = new Set(accountIds);
        if (
          value.source !== name ||
          value.mode !== 'live' ||
          response.accessMode !== 'READ_ONLY' ||
          value.checks !== undefined ||
          new Set(ids).size !== ids.length ||
          ids.some((id) => !allowed.has(id))
        )
          reject('ACCOUNT_IDENTITY', 'The broker account source or allowlist is inconsistent', 502);
        checks.push(brokerProbe(name, accountIds.length, ids.length));
        if (entries.length === 1) return { ...response, checks };
        data.push(...value.data);
        missing.push(...value.missing.map((code) => name + ':' + code));
      } catch (error) {
        if (
          entries.length === 1 ||
          !(error instanceof ProviderError) ||
          ['ABORTED', 'TIMEOUT'].includes(error.code) ||
          signal?.aborted
        )
          throw error;
        checks.push(brokerProbe(name, accountIds.length, 0, error.code));
        missing.push(name + ':account_list_unavailable');
      }
    }
    if (checks.every((row) => row.outcome === 'UNAVAILABLE')) throw new BrokerProbeFailure(checks);
    if (data.length > 1000)
      reject('RESPONSE_TOO_LARGE', 'Combined account list exceeds the supported limit', 502);
    return envelope('configured_brokers', data, {
      missing,
      checks,
      accessMode: 'READ_ONLY',
      complete: false,
    });
  };
}
