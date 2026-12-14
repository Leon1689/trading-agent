import {
  MonitorSessionRequestSchema,
  MonitorSessionReportSchema,
  matchesMonitorSession,
} from '../../../../packages/contracts/src/strategy-session.ts';
import { scopeParameter } from '../../../../packages/contracts/src/http-parameters.ts';
import type { Hono } from 'hono';
import {
  MonitorScopesSchema,
  MonitorStartRequestSchema,
  MonitorSnapshotRequestSchema,
  MonitorMutationRequestSchema,
  MonitorReplaceRequestSchema,
  StrategyArchiveRequestSchema,
} from '../../../../packages/contracts/src/strategy-monitor-api.ts';
import type { ApiEnv } from '../http.ts';
import { ApiFailure, parseInput, readJson, success } from '../http.ts';
import type { StrategyControlApiPort } from '../ports.ts';

export function registerStrategyControlRoutes(
  app: Hono<ApiEnv>,
  port: StrategyControlApiPort,
  requestBytes: number,
): void {
  app.get('/api/strategy-monitors', async (context) => {
    const query = new URL(context.req.url).searchParams;
    if (
      [...query.keys()].some((key) => key !== 'allowedScopes') ||
      query.getAll('allowedScopes').length > 1
    )
      throw new ApiFailure('VALIDATION_FAILED', '监控查询参数无效。');
    const input = parseInput(MonitorScopesSchema, {
      allowedScopes: parseInput(scopeParameter, query.get('allowedScopes') ?? ''),
    });
    return success(context, await port.list(input, context.get('human')));
  });
  app.post('/api/strategy-monitors/session', async (context) => {
    if (new URL(context.req.url).search)
      throw new ApiFailure('VALIDATION_FAILED', '账户核验不接受查询参数。', 400);
    const input = await readJson(context, MonitorSessionRequestSchema, requestBytes);
    const selection = context.get('session').accountSelection;
    const bound = selection.binding();
    const human = context.get('human');
    const signal = AbortSignal.any([human.signal, bound.signal]);
    const current = (): void => {
      selection.requireCurrent(bound.selection, input.accountId);
      if (!bound.selection.accountId || bound.selection.revision !== input.selectionRevision)
        throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '请先选中要核验的监控账户。', 409);
      signal.throwIfAborted();
    };
    current();
    const report = MonitorSessionReportSchema.parse(
      await port.reviewSession(input, { ...human, signal }),
    );
    current();
    if (!matchesMonitorSession(input, report))
      throw new ApiFailure('ACCOUNT_MISMATCH', '核验结果与本次监控不一致。', 502);
    return success(context, report);
  });
  app.post('/api/strategy-monitors', async (context) =>
    success(
      context,
      await port.start(
        await readJson(context, MonitorStartRequestSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.post('/api/strategy-data', async (context) =>
    success(
      context,
      await port.saveSnapshot(
        await readJson(context, MonitorSnapshotRequestSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.post('/api/strategy-monitors/pause', async (context) =>
    success(
      context,
      await port.pause(
        await readJson(context, MonitorMutationRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/strategy-monitors/resume', async (context) =>
    success(
      context,
      await port.resume(
        await readJson(context, MonitorMutationRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/strategy-monitors/end', async (context) =>
    success(
      context,
      await port.end(
        await readJson(context, MonitorMutationRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/strategy-monitors/replace-snapshot', async (context) =>
    success(
      context,
      await port.replaceSnapshot(
        await readJson(context, MonitorReplaceRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/strategies/archive', async (context) =>
    success(
      context,
      await port.archive(
        await readJson(context, StrategyArchiveRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
