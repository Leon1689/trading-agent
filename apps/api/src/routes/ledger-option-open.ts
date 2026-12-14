import type { Hono } from 'hono';
import {
  LedgerOptionOpenReadRequestSchema,
  LedgerOptionOpenPreviewRequestSchema,
  LedgerOptionOpenSaveRequestSchema,
} from '../../../../packages/contracts/src/ledger-option-open.ts';
import type { LedgerOptionOpenApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerLedgerOptionOpenRoutes(
  app: Hono<ApiEnv>,
  port: LedgerOptionOpenApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/ledger-option-open/context', async (context) =>
    success(
      context,
      await port.context(
        await readJson(context, LedgerOptionOpenReadRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-option-open/preview', async (context) =>
    success(
      context,
      await port.preview(
        await readJson(context, LedgerOptionOpenPreviewRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-option-open/save', async (context) =>
    success(
      context,
      await port.save(
        await readJson(context, LedgerOptionOpenSaveRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
