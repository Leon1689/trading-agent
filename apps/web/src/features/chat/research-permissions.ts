export function canSaveResearch(scopes: readonly string[]): boolean {
  return scopes.includes('portfolio') && scopes.includes('researchWrite');
}

// Saving cannot make new data visible. Keep a draft when only that checkbox
// changes, and remount it for any change of data access, account or conversation.
export function researchReadKey(scopes: readonly string[]): string {
  return scopes
    .filter((scope) => scope !== 'researchWrite')
    .sort()
    .join(',');
}
