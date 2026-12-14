export const retentionPreviewLifetimeMs = 5 * 60 * 1000;
export function retentionCutoff(now: number, days: number): number {
  return now - days * 86400000;
}
/** Retention measures the database last-change instant, never an inferred creation date. */
export function eligibleForArchive(
  notice: {
    read: boolean;
    updatedAt: string;
    archivedAt?: string | null;
  },
  cutoff: number,
): boolean {
  return notice.read && !notice.archivedAt && Date.parse(notice.updatedAt) <= cutoff;
}
