import { isObject, reject } from './provider-values.ts';

const ownerFields = new Set([
  'accountid',
  'acctid',
  'accid',
  'tradeaccountid',
  'brokeraccountid',
  'trdaccid',
]);

/**
 * A fixed account endpoint may omit the native ID. Check any explicit IDs in the
 * bounded transport response before schemas drop unknown fields or rows are sliced.
 */
export function assertSnapshotOwner(value: unknown, nativeId: string): void {
  if (Array.isArray(value)) {
    for (const item of value) assertSnapshotOwner(item, nativeId);
    return;
  }
  if (!isObject(value)) return;
  for (const [key, field] of Object.entries(value)) {
    if (ownerFields.has(key.toLowerCase().replaceAll('_', '')) && field !== nativeId)
      reject('ACCOUNT_IDENTITY', 'Broker snapshot contains conflicting account identities', 502);
    assertSnapshotOwner(field, nativeId);
  }
}
