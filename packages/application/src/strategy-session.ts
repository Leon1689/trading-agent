import type { StrategyMonitor } from '../../domain/src/strategy-controls.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import {
  MonitorSessionReportSchema,
  MonitorSessionRequestSchema,
} from '../../contracts/src/strategy-session.ts';
import type {
  MonitorSessionReport,
  MonitorObservation,
} from '../../contracts/src/strategy-session.ts';

interface SessionReviewPorts {
  monitor(id: string): StrategyMonitor;
  executionAllowed(accountId: string): boolean;
  observe(accountId: string): Promise<{ observation: MonitorObservation; readRevision: number }>;
}
/** A point-in-time read. This capability cannot start a monitor or change an order. */
export async function reviewMonitorSession(
  raw: unknown,
  context: { authority: 'HUMAN_UI'; signal?: AbortSignal },
  ports: SessionReviewPorts,
): Promise<MonitorSessionReport> {
  const request = MonitorSessionRequestSchema.parse(raw);
  const { id, accountId, expectedRevision, selectionRevision } = request;
  const allowedScopes: readonly string[] = request.allowedScopes;
  const current = (): void => {
    context.signal?.throwIfAborted();
    if (
      context.authority !== 'HUMAN_UI' ||
      !['portfolio', 'trade', 'broker'].every((scope) => allowedScopes.includes(scope))
    )
      throw new TradingError('SCOPE_DENIED', '仅限本人授权策略、拟单和券商只读后核验。', 403);
    const row = ports.monitor(id);
    if (!row.requiredScopes.every((scope) => allowedScopes.includes(scope)))
      throw new TradingError('SCOPE_DENIED', '策略资料需要独立授权。', 403);
    if (row.id !== id || row.revision !== expectedRevision || row.status === 'ENDED')
      throw new TradingError('VERSION_CONFLICT', '监控已变化或结束，请刷新。', 409);
    if (
      row.mode !== 'PAPER_DRAFT_ONLY' ||
      row.accountId !== accountId ||
      !ports.executionAllowed(accountId)
    )
      throw new TradingError('PAPER_EXECUTION_DENIED', '请核对监控账户和独立的模拟配置。', 403);
  };
  current();
  const { observation, readRevision } = await ports.observe(accountId);
  current();
  return MonitorSessionReportSchema.parse({
    id,
    accountId,
    expectedRevision,
    selectionRevision,
    observation,
    readRevision,
    mode: 'PAPER_DRAFT_ONLY',
    submissionAuthorized: false,
    requiresHumanConfirmation: true,
  });
}
