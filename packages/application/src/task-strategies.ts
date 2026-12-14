import { ResourceIdSchema } from '../../contracts/src/api.ts';
import { TaskStrategySaveSchema } from '../../contracts/src/task-runtime.ts';
import { assertTrading } from '../../domain/src/trading-error.ts';
import type { TaskStrategyRepository, TaskStrategies } from '../../domain/src/task-strategies.ts';
import type { TaskContext } from '../../domain/src/trading-task-ports.ts';

/** Version ownership and scope checks are application rules, not SQLite operations. */
export function createTaskStrategies(input: {
  repository: TaskStrategyRepository;
  createId(): string;
}): TaskStrategies {
  const { repository } = input;
  const guard = (context: TaskContext): void => {
    context.signal?.throwIfAborted();
    context.assertCurrent?.();
  };
  const requireScopes = (scopes: readonly string[], context: TaskContext): void => {
    assertTrading(
      scopes.every((scope) => context.allowedScopes.includes(scope)),
      'SCOPE_DENIED',
      '策略包含本轮未授权的私人资料。',
      403,
    );
  };
  return {
    getVersion(id, context) {
      guard(context);
      const head = repository.getHead(id);
      if (head) requireScopes(head.requiredScopes, context);
      const saved = repository.getVersion(head?.versionId ?? id);
      guard(context);
      if (saved) requireScopes(saved.requiredScopes, context);
      return saved;
    },
    saveVersion(value, context) {
      const parsed = TaskStrategySaveSchema.parse(value);
      const originChatId =
        context.chatId === undefined ? undefined : ResourceIdSchema.parse(context.chatId);
      requireScopes(parsed.requiredScopes, context);
      guard(context);
      return repository.transaction(() => {
        const strategyId = parsed.strategyId ?? input.createId();
        assertTrading(
          !repository.isArchived(strategyId),
          'STRATEGY_ARCHIVED',
          '已归档策略不可修改；历史版本与回测仍保留。',
          409,
        );
        const head = repository.getHead(strategyId);
        if (head) {
          requireScopes(head.requiredScopes, context);
          assertTrading(
            parsed.expectedVersion === head.version,
            'VERSION_CONFLICT',
            '策略已更新，请读取当前版本。',
            409,
          );
        } else {
          assertTrading(
            parsed.expectedVersion === undefined || parsed.expectedVersion === 0,
            'VERSION_CONFLICT',
            '策略版本不存在。',
            409,
          );
        }
        guard(context);
        const version = (head?.version ?? 0) + 1;
        const id = `${strategyId}:v${version}`;
        const saved = repository.saveVersion({
          id,
          ...(originChatId === undefined ? {} : { originChatId }),
          strategyId,
          version,
          fields: parsed.fields,
          parameterSources: parsed.parameterSources,
          ...(parsed.parameterOrigins ? { parameterOrigins: parsed.parameterOrigins } : {}),
          requiredScopes: [...new Set([...(head?.requiredScopes ?? []), ...parsed.requiredScopes])],
          status: parsed.status,
          running: false,
        });
        repository.saveHead(
          { id: strategyId, version, versionId: id, requiredScopes: saved.requiredScopes },
          head?.revision ?? 0,
        );
        return saved;
      });
    },
  };
}
