import { pageInteger } from '../../../../packages/contracts/src/http-parameters.ts';
import type { Hono } from 'hono';
import {
  PredictionWatchInputSchema,
  WatchlistQuerySchema,
  WatchlistRemoveSchema,
} from '../../../../packages/contracts/src/watchlist.ts';
import { readJson, success, parseInput, parseQuery } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { WatchlistApiPort } from '../ports.ts';

export function registerWatchlistRoutes(
  app: Hono<ApiEnv>,
  port: WatchlistApiPort,
  bytes: number,
): void {
  app.get('/api/watchlist', async (context) => {
    const query = parseQuery(
      context,
      WatchlistQuerySchema.extend({
        limit: pageInteger(1, 1000).default(50),
        offset: pageInteger(0, 1000000).default(0),
      }),
    );
    return success(context, await port.search(query, context.get('human')));
  });
  app.post('/api/watchlist/predictions', async (context) =>
    success(
      context,
      await port.addPrediction(
        await readJson(context, PredictionWatchInputSchema, bytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/watchlist/:id/remove', async (context) => {
    const input = await readJson(context, WatchlistRemoveSchema.omit({ id: true }), bytes);
    return success(
      context,
      await port.remove(
        parseInput(WatchlistRemoveSchema, { ...input, id: context.req.param('id') }),
        context.get('human'),
      ),
    );
  });
}
