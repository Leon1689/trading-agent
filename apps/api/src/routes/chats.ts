import { AccountSelectionSchema } from '../../../../packages/contracts/src/account-selection.ts';
import { bindChatAccount, requireChatHistory } from './chat-context.ts';
import type { Hono } from 'hono';
import {
  ChatListQuerySchema,
  CreateChatSchema,
  EmptyBodySchema,
  ResourceIdSchema,
  RevisionBodySchema,
  SendChatSchema,
  UpdateChatSchema,
} from '../../../../packages/contracts/src/api.ts';
import { ApiFailure, parseInput, parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ChatApiPort } from '../ports.ts';

/** Abort only the running conversation. This route has no order-execution port. */
export function registerChatRoutes(
  app: Hono<ApiEnv>,
  chats: ChatApiPort,
  requestBytes: number,
): void {
  const active = new Map<string, { sessionId: string; controller: AbortController }>();
  app.get('/api/chats', async (context) => {
    const { human } = bindChatAccount(context);
    const value = await chats.list(parseQuery(context, ChatListQuerySchema), human);
    human.signal.throwIfAborted();
    return success(context, value);
  });
  app.post('/api/chats', async (context) => {
    const { selection, ...input } = await readJson(
      context,
      CreateChatSchema.extend({ selection: AccountSelectionSchema.optional() }),
      requestBytes,
    );
    const { human } = bindChatAccount(context, selection);
    const result = await chats.create(input, human);
    human.signal.throwIfAborted();
    return success(context, result, 201);
  });
  app.get('/api/chats/:id', async (context) => {
    const { human } = bindChatAccount(context);
    const result = await chats.get(parseInput(ResourceIdSchema, context.req.param('id')), human);
    human.signal.throwIfAborted();
    return success(context, requireChatHistory(result, human.selectedAccountId));
  });
  app.patch('/api/chats/:id', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    return success(
      context,
      await chats.update(
        id,
        await readJson(context, UpdateChatSchema, requestBytes),
        bindChatAccount(context).human,
      ),
    );
  });
  app.post('/api/chats/:id/messages', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, SendChatSchema, requestBytes);
    if (active.has(id))
      throw new ApiFailure('CHAT_BUSY', 'This conversation already has an active turn.', 409);
    const { human, selection } = bindChatAccount(context, input.selection);
    const run = { sessionId: human.humanSessionId, controller: new AbortController() };
    active.set(id, run);
    const signal = AbortSignal.any([human.signal, run.controller.signal]);
    try {
      const value = await chats.send(id, { ...input, selection }, { ...human, signal });
      signal.throwIfAborted();
      return success(context, value);
    } finally {
      if (active.get(id) === run) active.delete(id);
    }
  });
  app.post('/api/chats/:id/cancel', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    await readJson(context, EmptyBodySchema, requestBytes);
    const run = active.get(id);
    if (!run)
      throw new ApiFailure(
        'NO_ACTIVE_TURN',
        'No active turn was found; refresh the conversation state.',
        409,
      );
    if (run.sessionId !== context.get('human').humanSessionId)
      throw new ApiFailure(
        'PERMISSION_DENIED',
        'Only the browser session that started this turn can interrupt it.',
        403,
      );
    run.controller.abort();
    return success(context, { id, status: 'CANCELLING', orderCancellation: false });
  });
  app.post('/api/chats/:id/recover', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    return success(
      context,
      await chats.recover(id, input.revision, bindChatAccount(context).human),
    );
  });
}
