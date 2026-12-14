import {
  LedgerBindingReportSchema,
  LedgerBindingResultSchema,
} from '../../../../packages/contracts/src/ledger-bindings.ts';
import type { Hono } from 'hono';
import { LedgerBindingSchema, LedgerUnbindSchema } from '../../../../packages/contracts/src/api.ts';
import { parseInput, parseResponse, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { LedgerBindingApiPort } from '../ports.ts';

export function registerLedgerBindingRoutes(
  app: Hono<ApiEnv>,
  bindings: LedgerBindingApiPort,
  requestBytes: number,
): void {
  app.get('/api/ledger-bindings', async (context) =>
    success(
      context,
      parseResponse(LedgerBindingReportSchema, await bindings.list(context.get('human'))),
    ),
  );
  app.post('/api/human/ledger-bindings', async (context) =>
    success(
      context,
      parseResponse(
        LedgerBindingResultSchema,
        await bindings.bind(
          await readJson(context, LedgerBindingSchema, requestBytes),
          context.get('human'),
        ),
      ),
    ),
  );
  app.post('/api/human/ledger-bindings/:symbol/unbind', async (context) =>
    success(
      context,
      parseResponse(
        LedgerBindingResultSchema,
        await bindings.unbind(
          parseInput(LedgerBindingSchema.shape.symbol, context.req.param('symbol')),
          await readJson(context, LedgerUnbindSchema, requestBytes),
          context.get('human'),
        ),
      ),
    ),
  );
}
