export type RemovalBlocker = 'TRASH_FIRST' | 'BUSY' | 'LINKED' | 'NATIVE' | 'UNMANAGED';
/** Only a discarded, inactive, independent web conversation or an unlinked managed file may be purged. */
export function removalBlockers(record: {
  kind: 'CHAT' | 'FILE' | 'WATCHLIST';
  managed: boolean;
  trashed: boolean;
  running: boolean;
  native: boolean;
  linked: boolean;
}): RemovalBlocker[] {
  const blocked: RemovalBlocker[] = [];
  if (!record.managed) blocked.push('UNMANAGED');
  if (record.kind === 'CHAT' && !record.trashed) blocked.push('TRASH_FIRST');
  if (record.running) blocked.push('BUSY');
  if (record.native) blocked.push('NATIVE');
  if (record.linked) blocked.push('LINKED');
  return blocked;
}
