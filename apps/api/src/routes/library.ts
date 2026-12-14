import { bindChatAccount } from './chat-context.ts';
import { pageInteger } from '../../../../packages/contracts/src/http-parameters.ts';
import {
  ConversationStrategiesQuerySchema,
  ConversationStrategiesSchema,
} from '../../../../packages/contracts/src/conversation-strategies.ts';
import type { Hono } from 'hono';
import { StrategyLibraryListSchema } from '../../../../packages/contracts/src/trading-library.ts';
import { EmptyBodySchema, ResourceIdSchema } from '../../../../packages/contracts/src/api.ts';
import { fileImportSchema } from '../../../../packages/contracts/src/files.ts';
import { savePortfolioSchema } from '../../../../packages/contracts/src/portfolio.ts';
import { parseInput, parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { LibraryApiPort } from '../ports.ts';

export function registerLibraryRoutes(
  app: Hono<ApiEnv>,
  library: LibraryApiPort,
  requestBytes: number,
): void {
  app.post('/api/chats/:id/strategies/query', async (context) => {
    const id = parseInput(ResourceIdSchema, context.req.param('id'));
    const input = await readJson(context, ConversationStrategiesQuerySchema, requestBytes);
    const value = await library.conversationStrategies(id, input, bindChatAccount(context).human);
    return success(context, ConversationStrategiesSchema.parse(value));
  });
  app.get('/api/files', async (context) =>
    success(context, await library.listFiles(context.get('human'))),
  );
  app.post('/api/files', async (context) =>
    success(
      context,
      await library.importFile(
        await readJson(context, fileImportSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.get('/api/files/:id', async (context) =>
    success(
      context,
      await library.getFile(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/files/:id/inspect-events', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    return success(
      context,
      await library.inspectFile(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    );
  });
  app.post('/api/chats/:id/export', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    return success(
      context,
      await library.exportChat(
        parseInput(ResourceIdSchema, context.req.param('id')),
        bindChatAccount(context).human,
      ),
      201,
    );
  });
  app.get('/api/portfolios', async (context) =>
    success(context, await library.listPortfolios(context.get('human'))),
  );
  app.post('/api/portfolios', async (context) =>
    success(
      context,
      await library.savePortfolio(
        await readJson(context, savePortfolioSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.get('/api/portfolios/:id', async (context) =>
    success(
      context,
      await library.getPortfolio(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    ),
  );
  app.get('/api/strategies', async (context) =>
    success(
      context,
      await library.listStrategies(
        parseQuery(
          context,
          StrategyLibraryListSchema.extend({
            limit: pageInteger(1, 200).default(100),
            offset: pageInteger(0, Number.MAX_SAFE_INTEGER).default(0),
          }),
        ),
        context.get('human'),
      ),
    ),
  );
  app.get('/api/strategies/:id', async (context) =>
    success(
      context,
      await library.getStrategy(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    ),
  );
  app.get('/api/backtests', async (context) =>
    success(context, await library.listBacktests(context.get('human'))),
  );
  app.get('/api/backtests/:id', async (context) =>
    success(
      context,
      await library.getBacktest(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    ),
  );
}
