import {
  ConversationStrategiesQuerySchema,
  ConversationStrategiesSchema,
} from '../../contracts/src/conversation-strategies.ts';
import type { ConversationStrategies } from '../../contracts/src/conversation-strategies.ts';
import { ResourceIdSchema } from '../../contracts/src/api.ts';
import { assertTrading } from '../../domain/src/trading-error.ts';
import type { TaskContext } from '../../domain/src/trading-task-ports.ts';
import type { TradingLibraryRepository } from '../../domain/src/trading-library.ts';
import type { StrategyMonitor } from '../../domain/src/strategy-controls.ts';

export interface ConversationStrategyDependencies {
  repository: Pick<
    TradingLibraryRepository,
    'listHeads' | 'listVersions' | 'getVersion' | 'getArchive'
  >;
  assertConversationReadable(chatId: string): void;
  listMonitors(context: TaskContext): readonly StrategyMonitor[];
}

/** Read-only projection: conversation provenance is not a claim that a strategy is running. */
export function createConversationStrategies(dependencies: ConversationStrategyDependencies): {
  list(chatId: string, input: unknown, signal?: AbortSignal): ConversationStrategies;
} {
  return {
    list(chatId, input, signal) {
      const id = ResourceIdSchema.parse(chatId);
      const query = ConversationStrategiesQuerySchema.parse(input);
      signal?.throwIfAborted();
      assertTrading(
        query.allowedScopes.includes('portfolio'),
        'SCOPE_DENIED',
        '请单独允许私人研究与策略。',
        403,
      );
      dependencies.assertConversationReadable(id);
      const context: TaskContext = { allowedScopes: query.allowedScopes, signal };
      const permitted = (required: readonly string[]): boolean =>
        required.every((scope) => context.allowedScopes.includes(scope));
      // Filter before counting or pagination; no names, counts or linked versions of hidden records escape.
      const visible = dependencies.repository.listHeads().flatMap((head) => {
        if (!permitted(head.requiredScopes)) return [];
        const current = dependencies.repository.getVersion(head.versionId);
        if (!current || !permitted(current.requiredScopes)) return [];
        const linked = dependencies.repository
          .listVersions(head.id)
          .filter((version) => version.originChatId === id && permitted(version.requiredScopes));
        if (!linked.length) return [];
        const name = typeof current.fields.name === 'string' ? current.fields.name : '未命名策略';
        return [
          {
            strategyId: head.id,
            versionId: current.id,
            version: current.version,
            name,
            parameterStatus: current.status,
            archivedAt: dependencies.repository.getArchive?.(head.id)?.archivedAt ?? null,
            linkedVersionIds: linked.map((version) => version.id),
          },
        ];
      });
      const page = visible.slice(query.offset, query.offset + query.limit);
      const monitors = page.length ? dependencies.listMonitors(context) : [];
      signal?.throwIfAborted();
      return ConversationStrategiesSchema.parse({
        chatId: id,
        items: page.map((row) => ({
          ...row,
          monitors: monitors
            .filter(
              (monitor) =>
                monitor.strategyId === row.strategyId && permitted(monitor.requiredScopes),
            )
            .map((monitor) => ({
              id: monitor.id,
              versionId: monitor.strategyVersionId,
              status: monitor.status,
              mode: monitor.mode,
            })),
        })),
        total: visible.length,
        offset: query.offset,
        limit: query.limit,
        hasMore: query.offset + page.length < visible.length,
      });
    },
  };
}
