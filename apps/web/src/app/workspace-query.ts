import type { z } from 'zod';
import { ApiScopeSchema } from '../../../../packages/contracts/src/api.ts';
import { WorkspaceSearchInputSchema } from '../../../../packages/contracts/src/workspace-search.ts';
import { SearchViewSchema } from '../../../../packages/contracts/src/workbench-views.ts';
import type { ApiClient } from '../shared/api.ts';

export type SearchPage = z.infer<typeof SearchViewSchema>;
export type SearchState =
  | { status: 'idle' | 'pending' }
  | { status: 'complete'; page: SearchPage }
  | { status: 'failed'; error: unknown };

/** Each search is bound to its exact scope and query. Invalidation must also work
 * if a response was already parsed or a transport ignores cancellation. */
export class WorkspaceQuery {
  private active: AbortController | null = null;
  private readonly client: Pick<ApiClient, 'write'>;
  constructor(client: Pick<ApiClient, 'write'>) {
    this.client = client;
  }
  cancel(): void {
    this.active?.abort();
    this.active = null;
  }
  async search(
    query: string,
    includePrivate: boolean,
    offset: number,
    publish: (state: SearchState) => void,
  ): Promise<void> {
    this.cancel();
    const request = new AbortController();
    this.active = request;
    publish({ status: 'pending' });
    try {
      const input = WorkspaceSearchInputSchema.parse({
        query,
        kinds: ['CHAT', 'STRATEGY', 'NOTIFICATION'],
        allowedScopes: includePrivate
          ? [...ApiScopeSchema.options]
          : ['market', 'compute', 'predict'],
        includeArchived: true,
        includeDeleted: false,
        limit: 30,
        offset,
      });
      const schema = SearchViewSchema.refine(
        (page) => page.limit === input.limit && page.offset === input.offset,
      );
      const page = await this.client.write('/api/search', input, schema, 'POST', request.signal);
      if (!request.signal.aborted) publish({ status: 'complete', page });
    } catch (error) {
      if (!request.signal.aborted) publish({ status: 'failed', error });
    } finally {
      if (this.active === request) this.active = null;
    }
  }
}
