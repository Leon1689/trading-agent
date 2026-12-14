import type { SearchInput, SearchPorts, SearchResult } from '../../domain/src/workspace-search.ts';

/** Filter private records before search, count and pagination; only bounded snippets leave the service. */
export class WorkspaceSearchService {
  private readonly ports: SearchPorts;
  constructor(ports: SearchPorts) {
    this.ports = ports;
  }
  search(input: SearchInput, selectedAccountId?: string | null): SearchResult {
    const needle = input.query.toLocaleLowerCase();
    const batches = [...new Set(input.kinds)].map((kind) =>
      this.ports.read(kind, selectedAccountId),
    );
    const matches = batches
      .flatMap((batch) => batch.items)
      .filter((item) => item.requiredScopes.every((scope) => input.allowedScopes.includes(scope)))
      .filter(
        (item) =>
          (input.includeArchived || !item.archived) && (input.includeDeleted || !item.deleted),
      )
      .filter((item) => `${item.title}\n${item.text}`.toLocaleLowerCase().includes(needle))
      .sort(
        (left, right) =>
          (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '') ||
          left.kind.localeCompare(right.kind) ||
          left.id.localeCompare(right.id),
      );
    const items = matches.slice(input.offset, input.offset + input.limit).map((item) => {
      const at = item.text.toLocaleLowerCase().indexOf(needle);
      const start = Math.max(0, at - 60);
      return {
        kind: item.kind,
        id: item.id,
        title: item.title,
        excerpt: item.text.slice(start, start + 240),
        updatedAt: item.updatedAt,
      };
    });
    return {
      items,
      total: matches.length,
      limit: input.limit,
      offset: input.offset,
      hasMore: input.offset + items.length < matches.length,
      complete: batches.every((batch) => batch.complete),
    };
  }
}
