import { bindHumanSelection } from './human-selection.ts';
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
import { readJson, success, ApiFailure } from '../http.ts';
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
  app.post('/api/strategy-research/detail', async (c) => {
    const input = await readJson(c, ArenaDetailSchema, bytes);
    const bound = input.paperCheck ? bindHumanSelection(c, input.paperCheck) : null;
    const result = ArenaDetailResultSchema.parse(
      await port.detail(input, bound?.human ?? c.get('human')),
    );
    if (
      Boolean(bound) !== Boolean(result.paperCheck) ||
      result.row.strategyId !== input.strategyId ||
      result.row.runId !== input.runId ||
      (input.range &&
        (result.range.from !== input.range.from || result.range.to !== input.range.to))
    )
      throw new ApiFailure('STRATEGY_RESULT_MISMATCH', '策略记录或期间已变化。', 502);
    if (bound && result.paperCheck) {
      bound.check(result.paperCheck);
      if (
        result.reconciliation?.accountLabel !== result.paperCheck.accountId ||
        result.row.kind !== 'SIMULATION' ||
        result.row.dataAuthority !== 'USER_IMPORTED_RECORDS' ||
        result.paperCheck.total !== result.trades.length
      )
        throw new ApiFailure('STRATEGY_RESULT_MISMATCH', '仿真记录和核对结果不一致。', 502);
    }
    return success(c, result);
  });
  app.post('/api/strategy-research/follow', async (c) =>
    success(
      c,
      ArenaFollowResultSchema.parse(
        await port.follow(await readJson(c, ArenaFollowSchema, bytes), c.get('human')),
      ),
    ),
  );
}
