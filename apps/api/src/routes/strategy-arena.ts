import {
  StrategyLocalInputSchema,
  StrategyLocalSaveSchema,
  StrategyLocalResultSchema,
} from '../../../../packages/contracts/src/strategy-local-history.ts';
import {
  StrategyRecordImportSchema,
  StrategyRecordImportResultSchema,
} from '../../../../packages/contracts/src/strategy-records.ts';
import type { Hono } from 'hono';
import {
  ArenaListSchema,
  ArenaHistorySchema,
  ArenaHistoryResultSchema,
  ArenaDetailSchema,
  ArenaFollowSchema,
  ArenaListResultSchema,
  ArenaDetailResultSchema,
  ArenaFollowResultSchema,
} from '../../../../packages/contracts/src/strategy-arena.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { StrategyArenaApiPort } from '../ports.ts';
export function registerStrategyArenaRoutes(
  app: Hono<ApiEnv>,
  port: StrategyArenaApiPort,
  bytes: number,
): void {
  app.post('/api/strategy-research/local/preview', async (c) =>
    success(
      c,
      StrategyLocalResultSchema.parse(
        await port.previewLocal(await readJson(c, StrategyLocalInputSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-research/local/save', async (c) =>
    success(
      c,
      StrategyLocalResultSchema.parse(
        await port.saveLocal(await readJson(c, StrategyLocalSaveSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-research/import', async (c) =>
    success(
      c,
      StrategyRecordImportResultSchema.parse(
        await port.importRecord(
          await readJson(c, StrategyRecordImportSchema, bytes),
          c.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/strategy-research/list', async (c) =>
    success(
      c,
      ArenaListResultSchema.parse(
        await port.list(await readJson(c, ArenaListSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-research/history', async (c) =>
    success(
      c,
      ArenaHistoryResultSchema.parse(
        await port.history(await readJson(c, ArenaHistorySchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-research/detail', async (c) =>
    success(
      c,
      ArenaDetailResultSchema.parse(
        await port.detail(await readJson(c, ArenaDetailSchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/strategy-research/follow', async (c) =>
    success(
      c,
      ArenaFollowResultSchema.parse(
        await port.follow(await readJson(c, ArenaFollowSchema, bytes), c.get('human')),
      ),
    ),
  );
}
