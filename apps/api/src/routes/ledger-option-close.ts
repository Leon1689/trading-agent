import type { Hono } from 'hono';
import {
  LedgerOptionCloseReadRequestSchema,
  LedgerOptionClosePreviewRequestSchema,
  LedgerOptionCloseSaveRequestSchema,
} from '../../../../packages/contracts/src/ledger-option-close.ts';
import type { LedgerOptionCloseApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerLedgerOptionCloseRoutes(
  app: Hono<ApiEnv>,
  port: LedgerOptionCloseApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/ledger-option-close/context', async (context) =>
    success(
      context,
      await port.context(
        await readJson(context, LedgerOptionCloseReadRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-option-close/preview', async (context) =>
    success(
      context,
      await port.preview(
        await readJson(context, LedgerOptionClosePreviewRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-option-close/save', async (context) =>
    success(
      context,
      await port.save(
        await readJson(context, LedgerOptionCloseSaveRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
