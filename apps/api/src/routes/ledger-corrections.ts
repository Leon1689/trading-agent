import {
  LedgerCorrectionReversalQuerySchema,
  LedgerCorrectionReversalInputSchema,
  LedgerCorrectionReversalSaveSchema,
} from '../../../../packages/contracts/src/ledger-correction-reversal.ts';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  LedgerCorrectionContextInputSchema,
  LedgerCorrectionInputSchema,
  LedgerCorrectionSaveSchema,
} from '../../../../packages/contracts/src/ledger-correction.ts';
import type { ApiEnv } from '../http.ts';
import { readJson, success } from '../http.ts';
import type { LedgerCorrectionsApiPort } from '../ports.ts';

const allowedScopes = z.array(z.literal('ledger')).max(1);
export function registerLedgerCorrectionRoutes(
  app: Hono<ApiEnv>,
  port: LedgerCorrectionsApiPort,
  limit: number,
): void {
  app.post('/api/human/ledger-corrections/reversal/context', async (context) =>
    success(
      context,
      await port.reversalContext(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionReversalQuerySchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-corrections/reversal/preview', async (context) =>
    success(
      context,
      await port.reversalPreview(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionReversalInputSchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-corrections/reversal/save', async (context) =>
    success(
      context,
      await port.reversalSave(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionReversalSaveSchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-corrections/context', async (context) =>
    success(
      context,
      await port.context(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionContextInputSchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-corrections/preview', async (context) =>
    success(
      context,
      await port.preview(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionInputSchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-corrections/save', async (context) =>
    success(
      context,
      await port.save(
        await readJson(
          context,
          z.strictObject({ input: LedgerCorrectionSaveSchema, allowedScopes }),
          limit,
        ),
        context.get('human'),
      ),
    ),
  );
}
