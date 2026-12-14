import { scopeParameter } from '../../../../packages/contracts/src/http-parameters.ts';
import { bindChatAccount } from './chat-context.ts';
import type { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  ApiScopesSchema,
  EmptyBodySchema,
  ResourceIdSchema,
} from '../../../../packages/contracts/src/api.ts';
import {
  chatJobStartSchema,
  chatJobHistoryInputSchema,
  chatJobRecoverSchema,
} from '../../../../packages/contracts/src/chat-jobs.ts';
import {
  ChatJobMetadataSchema,
  ChatHistoryPageSchema,
  ChatJobEventsSchema,
  ChatStreamQuerySchema,
} from '../../../../packages/contracts/src/chat-stream.ts';
import { ApiFailure, parseInput, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ChatJobsApiPort } from '../ports.ts';

export function registerChatJobRoutes(
  app: Hono<ApiEnv>,
  jobs: ChatJobsApiPort,
  requestBytes: number,
): void {
  app.post('/api/chats/:id/turns', async (context) => {
    const chatId = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, chatJobStartSchema, requestBytes);
    const { selection, human } = bindChatAccount(context, input.selection);
    return success(
      context,
      ChatJobMetadataSchema.parse(await jobs.start(chatId, { ...input, selection }, human)),
      202,
    );
  });
  app.get('/api/chats/:id/turns', async (context) => {
    const params = new URL(context.req.url).searchParams;
    const keys = ['limit', 'beforeCreatedAt', 'beforeId', 'allowedScopes'];
    if (
      [...params.keys()].some((key) => !keys.includes(key)) ||
      keys.some((key) => params.getAll(key).length > 1) ||
      params.has('beforeCreatedAt') !== params.has('beforeId') ||
      (params.has('limit') && !/^\d+$/.test(params.get('limit') ?? ''))
    )
      throw new ApiFailure('VALIDATION_FAILED', '历史轮次分页参数无效。', 400);
    const input = parseInput(chatJobHistoryInputSchema, {
      chatId: parseInput(ResourceIdSchema, context.req.param('id')),
      ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}),
      ...(params.has('beforeId')
        ? { before: { createdAt: params.get('beforeCreatedAt'), turnId: params.get('beforeId') } }
        : {}),
    });
    const page = ChatHistoryPageSchema.parse(
      await jobs.history(input, { ...bindChatAccount(context).human, ...metadataScopes(params) }),
    );
    if (
      page.items.length > input.limit ||
      page.items.some(
        (item) =>
          item.chatId !== input.chatId ||
          (input.before &&
            (item.createdAt > input.before.createdAt ||
              (item.createdAt === input.before.createdAt && item.turnId >= input.before.turnId))),
      )
    )
      throw new ApiFailure(
        'INVALID_RESPONSE',
        'The history page does not match the requested conversation and cursor.',
        502,
      );
    return success(context, page);
  });
  app.get('/api/chats/:id/turns/current', async (context) => {
    const params = new URL(context.req.url).searchParams;
    if (
      [...params.keys()].some((key) => key !== 'allowedScopes') ||
      params.getAll('allowedScopes').length > 1
    )
      throw new ApiFailure('VALIDATION_FAILED', '当前轮次参数无效。', 400);
    return success(
      context,
      ChatJobMetadataSchema.nullable().parse(
        await jobs.current(parseInput(ResourceIdSchema, context.req.param('id')), {
          ...bindChatAccount(context).human,
          ...metadataScopes(params),
        }),
      ),
    );
  });
  app.post('/api/chats/:id/turns/:turnId/cancel', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    const input = {
      chatId: parseInput(ResourceIdSchema, context.req.param('id')),
      turnId: parseInput(ResourceIdSchema, context.req.param('turnId')),
    };
    return success(
      context,
      ChatJobMetadataSchema.parse(await jobs.cancel(input, bindChatAccount(context).human)),
    );
  });
  app.post('/api/chats/:id/turns/:turnId/recover', async (context) => {
    const input = await readJson(
      context,
      chatJobRecoverSchema
        .pick({ expectedRevision: true })
        .extend({ allowedScopes: ApiScopesSchema }),
      requestBytes,
    );
    return success(
      context,
      ChatJobMetadataSchema.parse(
        await jobs.recover(
          {
            expectedRevision: input.expectedRevision,
            chatId: parseInput(ResourceIdSchema, context.req.param('id')),
            turnId: parseInput(ResourceIdSchema, context.req.param('turnId')),
          },
          { ...bindChatAccount(context).human, allowedScopes: input.allowedScopes },
        ),
      ),
    );
  });
  app.get('/api/chats/:id/turns/:turnId/events', async (context) => {
    const chatId = parseInput(ResourceIdSchema, context.req.param('id'));
    const turnId = parseInput(ResourceIdSchema, context.req.param('turnId'));
    const params = new URL(context.req.url).searchParams;
    if (
      [...params.keys()].some((key) => !['after', 'allowedScopes'].includes(key)) ||
      params.getAll('after').length > 1 ||
      params.getAll('allowedScopes').length > 1
    )
      throw new ApiFailure('VALIDATION_FAILED', '事件查询参数无效。', 400);
    const headerCursor = context.req.header('last-event-id');
    if (headerCursor !== undefined && !/^\d+$/.test(headerCursor))
      throw new ApiFailure('VALIDATION_FAILED', '事件游标无效。', 400);
    const queryCursor = params.get('after');
    if (queryCursor !== null && !/^\d+$/.test(queryCursor))
      throw new ApiFailure('VALIDATION_FAILED', '事件游标无效。', 400);
    const input = parseInput(ChatStreamQuerySchema, {
      after: Math.max(Number(queryCursor ?? 0), Number(headerCursor ?? 0)),
      allowedScopes: parseInput(scopeParameter, params.get('allowedScopes') ?? ''),
    });
    const { human } = bindChatAccount(context);
    let cursor = input.after;
    let committed = cursor;
    const read = async (): Promise<ReturnType<typeof ChatJobEventsSchema.parse>> => {
      human.signal.throwIfAborted();
      const page = ChatJobEventsSchema.parse(
        await jobs.read(
          { chatId, turnId, after: cursor, limit: 100 },
          { ...human, allowedScopes: input.allowedScopes },
        ),
      );
      human.signal.throwIfAborted();
      const through = page.events.at(-1)?.sequence ?? cursor;
      if (
        page.lastEventId < committed ||
        through > page.lastEventId ||
        page.hasMore !== through < page.lastEventId ||
        (page.hasMore && through <= cursor)
      )
        throw new ApiFailure('INVALID_RESPONSE', '事件分页未按已提交的游标推进。', 502);
      committed = page.lastEventId;
      let previous = cursor;
      for (const event of page.events) {
        if (
          event.sequence <= previous ||
          event.chatId !== chatId ||
          event.taskId !== turnId ||
          event.requiredScopes.some((scope) => !input.allowedScopes.includes(scope))
        )
          throw new ApiFailure('INVALID_RESPONSE', '事件顺序或归属不符合约定。', 502);
        previous = event.sequence;
      }
      return page;
    };
    // Authorization errors must remain HTTP errors, before streaming headers are sent.
    let page = await read();
    return streamSSE(
      context,
      async (stream) => {
        const stop = (): void => stream.abort();
        human.signal.addEventListener('abort', stop, { once: true });
        try {
          while (!stream.aborted && !human.signal.aborted) {
            for (const event of page.events) {
              human.signal.throwIfAborted();
              if (stream.aborted) return;
              await stream.writeSSE({
                id: String(event.sequence),
                event: event.type,
                data: JSON.stringify(event),
              });
              cursor = event.sequence;
            }
            if (!page.hasMore && !['QUEUED', 'RUNNING'].includes(page.status)) return;
            if (!page.hasMore) {
              await stream.write(': keepalive\n\n');
              await stream.sleep(500);
            }
            if (stream.aborted || human.signal.aborted) return;
            page = await read();
          }
        } finally {
          human.signal.removeEventListener('abort', stop);
        }
      },
      async (_error, stream) => {
        // Never serialize upstream errors, tool inputs, results or credentials into the stream.
        if (!stream.aborted && !human.signal.aborted)
          await stream.writeSSE({
            event: 'stream.error',
            data: JSON.stringify({ code: 'STREAM_INTERRUPTED' }),
          });
      },
    );
  });
}

/** Metadata alone never authorizes reading private event payloads. */
function metadataScopes(params: URLSearchParams): { allowedScopes?: string[] } {
  if (!params.has('allowedScopes')) return {};
  const raw = params.get('allowedScopes') ?? '';
  return {
    allowedScopes: parseInput(scopeParameter, raw),
  };
}
