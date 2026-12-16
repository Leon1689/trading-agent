import type { Hono } from 'hono';
import { StockCostRequestSchema } from '../../../../packages/contracts/src/stock-cost-report.ts';
import {
  StockBasisInputSchema,
  StockBasisSaveSchema,
} from '../../../../packages/contracts/src/stock-basis.ts';
import { ApiFailure, readJson, success, type ApiEnv } from '../http.ts';
import type { StockCostPort } from '../ports.ts';

export function registerStockCostRoutes(
  app: Hono<ApiEnv>,
  port: StockCostPort,
  limit: number,
): void {
  app.post('/api/human/stock-costs/view', async (ctx) => {
    const input = await readJson(ctx, StockCostRequestSchema, limit);
    const selection = ctx.get('session').accountSelection;
    const bound = selection.binding();
    const check = (): void => {
      if (
        bound.selection.accountId !== input.selection.accountId ||
        bound.selection.revision !== input.selection.revision
      )
        throw new ApiFailure('ACCOUNT_SELECTION_CHANGED', '请选择正确的账户和版本。', 409);
      bound.signal.throwIfAborted();
    };
    check();
    const actor = ctx.get('human');
    const response = await port.view(input, {
      ...actor,
      signal: AbortSignal.any([actor.signal, bound.signal]),
    });
    check();
    return success(ctx, response);
  });
  app.post('/api/human/stock-costs/preview', async (ctx) =>
    success(
      ctx,
      await port.preview(await readJson(ctx, StockBasisInputSchema, limit), ctx.get('human')),
    ),
  );
  app.post('/api/human/stock-costs/save', async (ctx) =>
    success(
      ctx,
      await port.save(await readJson(ctx, StockBasisSaveSchema, limit), ctx.get('human')),
    ),
  );
}
