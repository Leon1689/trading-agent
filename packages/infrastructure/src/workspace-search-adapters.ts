import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { ConstraintHistorySchema } from '../../contracts/src/chat-context.ts';
import type { SearchResult } from '../../domain/src/workspace-search.ts';
import { WorkspaceSearchInputSchema } from '../../contracts/src/workspace-search.ts';
import { WorkspaceSearchService } from '../../application/src/workspace-search.ts';
import type { SearchDocument, SearchKind } from '../../domain/src/workspace-search.ts';

interface SearchStore {
  list(kind: string, options: { limit: number; offset: number }): unknown[];
}
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}
function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
function scopes(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? value
    : value === undefined
      ? []
      : null;
}
export function createWorkspaceSearchAdapter(input: {
  store: SearchStore;
  fail(code: string, message: string, status?: number): Error;
}): Readonly<{
  search(
    value: unknown,
    context: { actor: 'human'; selectedAccountId?: string | null },
  ): SearchResult;
}> {
  const service = new WorkspaceSearchService({
    read: (kind, selectedAccountId) => {
      const storeKind: Record<SearchKind, string> = {
        CHAT: 'chat',
        STRATEGY: 'taskStrategyVersion',
        NOTIFICATION: 'notification',
      };
      const items: SearchDocument[] = [];
      let complete = false;
      for (let offset = 0; offset < 100000; offset += 1000) {
        const page = input.store.list(storeKind[kind], { limit: 1000, offset });
        for (const raw of page) {
          const row = object(raw);
          if (typeof row.id !== 'string') continue;
          if (kind === 'CHAT' && selectedAccountId !== undefined) {
            const history = ConstraintHistorySchema.safeParse(row.messages);
            if (
              (row.boundAccountId ?? null) !== selectedAccountId ||
              !history.success ||
              history.data.some(
                (m) => m.role === 'user' && (m.selection?.accountId ?? null) !== selectedAccountId,
              )
            )
              continue;
          }
          const required = scopes(kind === 'CHAT' ? row.historyScopes : row.requiredScopes);
          if (required === null) continue;
          const privateScopes = kind === 'STRATEGY' ? ['portfolio', ...required] : required;
          const fields = object(row.fields);
          const answers = Object.keys(fields).length ? fields : object(row.answers);
          const messages = Array.isArray(row.messages) ? row.messages.map(object) : [];
          // Older conversations can carry private grants on individual messages.
          if (kind === 'CHAT')
            for (const message of messages) {
              const granted = scopes(message.allowedScopes);
              if (granted === null) privateScopes.push('INVALID_SCOPE_RECORD');
              else
                privateScopes.push(
                  ...granted.filter((scope) => !['market', 'compute', 'predict'].includes(scope)),
                );
            }
          const title =
            kind === 'CHAT'
              ? text(row.title)
              : kind === 'STRATEGY'
                ? text(answers.name) || text(row.name) || row.id
                : text(row.title) || text(row.kind) || '通知';
          const content =
            kind === 'CHAT'
              ? messages.map((message) => text(message.content)).join('\n')
              : kind === 'STRATEGY'
                ? [
                    text(row.intent),
                    text(answers.objective),
                    text(answers.entryRule),
                    text(answers.exitRule),
                  ].join('\n')
                : [text(row.message), text(row.body), text(row.content)].join('\n');
          items.push({
            kind,
            id: row.id,
            title,
            text: content,
            updatedAt: text(row.updatedAt) || text(row.createdAt) || null,
            requiredScopes: [...new Set(privateScopes)],
            archived: row.archived === true,
            deleted: row.deleted === true,
          });
        }
        if (page.length < 1000) {
          complete = true;
          break;
        }
      }
      return { items, complete };
    },
  });
  return Object.freeze({
    search(value: unknown, context: { actor: 'human'; selectedAccountId?: string | null }) {
      if (context.actor !== 'human')
        throw input.fail('PERMISSION_DENIED', '统一资料搜索仅供本人界面使用。', 403);
      const parsed = WorkspaceSearchInputSchema.safeParse(value);
      if (!parsed.success) throw input.fail('VALIDATION_FAILED', '搜索范围、权限或查询格式无效。');
      return service.search(
        parsed.data,
        accountIdSchema.nullable().optional().parse(context.selectedAccountId),
      );
    },
  });
}
