import type { Hono } from 'hono';
import {
  OpeningCoverageInputSchema,
  OpeningCoverageSaveSchema,
} from '../../../../packages/contracts/src/ledger-opening-editor.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { LedgerOpeningApiPort } from '../ports.ts';
export function registerLedgerOpeningRoutes(
  app: Hono<ApiEnv>,
  ledger: LedgerOpeningApiPort,
  limit: number,
): void {
  app.post('/api/human/ledger-opening/preview', async (context) =>
    success(
      context,
      await ledger.preview(
        await readJson(context, OpeningCoverageInputSchema, limit),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-opening/save', async (context) =>
    success(
      context,
      await ledger.save(
        await readJson(context, OpeningCoverageSaveSchema, limit),
        context.get('human'),
      ),
    ),
  );
}
