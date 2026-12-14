import { z } from 'zod';
import {
  ConditionalWorkspaceReadSchema,
  ConditionalWorkspaceCreateSchema,
  ConditionalWorkspaceCancelSchema,
  ConditionalWorkspaceEvaluateSchema,
  ConditionalWorkspaceRecordSchema,
  ConditionalWorkspacePageSchema,
  ConditionalWorkspaceResultSchema,
} from '../../contracts/src/conditional-workspace.ts';
import { conditionalIdSchema } from '../../contracts/src/conditional-paper.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import type { ConditionalPaperAdapter, ConditionalStore } from './conditional-paper-adapters.ts';
import type { ConditionalWorkspaceRecord } from '../../contracts/src/conditional-workspace.ts';

interface Context {
  authority: 'HUMAN_UI';
  signal: AbortSignal;
}
function parse<T>(schema: z.ZodType<T>, value: unknown, response = false): T {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new TradingError(
      response ? 'CONDITION_RECORD_INVALID' : 'INVALID_CONDITION',
      '本地条件工作区输入或记录无效。',
      response ? 409 : 400,
    );
  return result.data;
}
function guard(scopes: readonly string[], context: Context): void {
  context.signal.throwIfAborted();
  if (
    context.authority !== 'HUMAN_UI' ||
    !scopes.includes('portfolio') ||
    !scopes.includes('compute')
  )
    throw new TradingError(
      'PERMISSION_DENIED',
      '请独立允许私人条件记录与确定性计算；这不授予订单执行。',
      403,
    );
}
function project(value: unknown): ConditionalWorkspaceRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return parse(ConditionalWorkspaceRecordSchema, value, true);
  const fields = Object.keys(ConditionalWorkspaceRecordSchema.shape);
  const row = Object.fromEntries(
    Object.entries(value).filter(([key, entry]) => fields.includes(key) && entry !== undefined),
  );
  return parse(ConditionalWorkspaceRecordSchema, row, true);
}
/** Browser-only projection of the existing scenario service; it has no confirm/submit capability. */
export function createConditionalWorkspaceAdapter(input: {
  conditions: Pick<ConditionalPaperAdapter, 'list' | 'get' | 'create' | 'cancel' | 'evaluate'>;
  store: Pick<ConditionalStore, 'transaction'>;
}): {
  read(value: unknown, context: Context): z.infer<typeof ConditionalWorkspacePageSchema>;
  create(value: unknown, context: Context): ConditionalWorkspaceRecord;
  cancel(id: string, value: unknown, context: Context): ConditionalWorkspaceRecord;
  evaluate(
    id: string,
    value: unknown,
    context: Context,
  ): z.infer<typeof ConditionalWorkspaceResultSchema>;
} {
  const requireId = (id: string): void => {
    parse(conditionalIdSchema, id);
    if (project(input.conditions.get(id)).id !== id)
      throw new TradingError('CONDITION_IDENTITY_MISMATCH', '条件记录身份与请求不一致。', 409);
  };
  return Object.freeze({
    read: (value: unknown, context: Context) => {
      const request = parse(ConditionalWorkspaceReadSchema, value);
      guard(request.allowedScopes, context);
      return input.store.transaction(() => {
        const rows = input.conditions.list({ limit: request.limit + 1, offset: request.offset });
        const items = rows.map(project);
        context.signal.throwIfAborted();
        return parse(
          ConditionalWorkspacePageSchema,
          {
            items: items.slice(0, request.limit),
            limit: request.limit,
            offset: request.offset,
            hasMore: items.length > request.limit,
            capabilities: {
              mode: 'LOCAL_CONDITIONAL_PREVIEW',
              reservesResources: false,
              submitsOrder: false,
              automaticEvaluation: false,
              brokerNativeConditions: 'BLOCKED',
              brokerOco: 'BLOCKED',
              brokerMultileg: 'BLOCKED',
              reason: 'BROKER_CONDITION_ADAPTER_NOT_IMPLEMENTED',
            },
          },
          true,
        );
      });
    },
    create: (value: unknown, context: Context) => {
      const request = parse(ConditionalWorkspaceCreateSchema, value);
      guard(request.allowedScopes, context);
      return input.store.transaction(() => {
        const record = project(input.conditions.create(request.input));
        context.signal.throwIfAborted();
        return record;
      });
    },
    cancel: (id: string, value: unknown, context: Context) => {
      const request = parse(ConditionalWorkspaceCancelSchema, value);
      guard(request.allowedScopes, context);
      requireId(id);
      const record = input.conditions.cancel({ id, revision: request.revision }, (value) => {
        project(value);
        context.signal.throwIfAborted();
      });
      return project(record);
    },
    evaluate: (id: string, value: unknown, context: Context) => {
      const request = parse(ConditionalWorkspaceEvaluateSchema, value);
      guard(request.allowedScopes, context);
      requireId(id);
      const output = (
        value: ReturnType<ConditionalPaperAdapter['evaluate']>,
      ): z.infer<typeof ConditionalWorkspaceResultSchema> => {
        if (value.orderSubmitted !== false)
          throw new TradingError('CONDITION_RESULT_INVALID', '本地预演不能报告订单提交。', 409);
        // Fresh legacy evaluations return a local token. Never issue a challenge or expose that token here.
        const draft = value.draft
          ? {
              id: value.draft.id,
              expiresAt: value.draft.expiresAt,
              order: value.draft.order,
              status: value.draft.status,
              executionEnabled: value.draft.executionEnabled,
              requiresHumanConfirmation: value.draft.requiresHumanConfirmation,
            }
          : undefined;
        const result = parse(
          ConditionalWorkspaceResultSchema,
          {
            condition: project(value.condition),
            matched: value.matched,
            orderSubmitted: false,
            confirmationTokenAvailable: false,
            ...(draft ? { draft, requiresHumanConfirmation: true } : {}),
            ...(value.quoteAuthority ? { quoteAuthority: value.quoteAuthority } : {}),
            ...(value.reason ? { reason: value.reason } : {}),
            ...(value.repeated ? { repeated: value.repeated } : {}),
          },
          true,
        );
        context.signal.throwIfAborted();
        return result;
      };
      return output(input.conditions.evaluate({ ...request.input, id }, output));
    },
  });
}
