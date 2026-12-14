import { bindChatAccount } from './chat-context.ts';
import type { Hono } from 'hono';
import {
  EmptyBodySchema,
  ResourceIdSchema,
  RevisionBodySchema,
  WorkspaceChatQuerySchema,
} from '../../../../packages/contracts/src/api.ts';
import { workspaceForkSchema } from '../../../../packages/contracts/src/workspace-features.ts';
import { ChatFeedbackInputSchema } from '../../../../packages/contracts/src/chat-feedback.ts';
import { parseInput, parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { WorkspaceApiPort } from '../ports.ts';

export function registerWorkspaceRoutes(
  app: Hono<ApiEnv>,
  workspace: WorkspaceApiPort,
  requestBytes: number,
): void {
  app.get('/api/workspace/chats/search', async (context) =>
    success(
      context,
      await workspace.searchChats(
        parseQuery(context, WorkspaceChatQuerySchema),
        bindChatAccount(context).human,
      ),
    ),
  );
  app.post('/api/chats/:id/fork', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, workspaceForkSchema.omit({ id: true }), requestBytes);
    return success(
      context,
      await workspace.forkChat({ id, ...input }, bindChatAccount(context).human),
      201,
    );
  });
  app.post('/api/chats/:id/trash', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    return success(
      context,
      await workspace.trashChat(id, input.revision, bindChatAccount(context).human),
    );
  });
  app.post('/api/chats/:id/restore', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    return success(
      context,
      await workspace.restoreChat(id, input.revision, bindChatAccount(context).human),
    );
  });
  app.get('/api/chats/:id/native', async (context) =>
    success(
      context,
      await workspace.describeNative(
        parseInput(ResourceIdSchema, context.req.param('id')),
        bindChatAccount(context).human,
      ),
    ),
  );
  app.post('/api/chats/:id/native-export', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    return success(
      context,
      await workspace.exportNative(
        parseInput(ResourceIdSchema, context.req.param('id')),
        bindChatAccount(context).human,
      ),
      201,
    );
  });
  app.post('/api/chats/:id/feedback', async (context) => {
    const chatId = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(
      context,
      ChatFeedbackInputSchema.omit({ chatId: true }),
      requestBytes,
    );
    return success(
      context,
      await workspace.recordFeedback({ chatId, ...input }, bindChatAccount(context).human),
      201,
    );
  });
}
