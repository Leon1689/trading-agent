import {
  ExecutionResolutionPrepareSchema,
  ExecutionResolutionApplySchema,
  ExecutionResolutionPreviewSchema,
  ExecutionResolutionRecordSchema,
} from '../../../../packages/contracts/src/execution-resolutions.ts';
import type { Hono } from 'hono';
import {
  ReconciliationQuerySchema,
  ReconciliationHumanCreateSchema,
  ReconciliationHumanReviewSchema,
  ReconciliationDetailSchema,
  reconciliationIdSchema,
} from '../../../../packages/contracts/src/reconciliation.ts';
import type { ReconciliationApiPort } from '../ports.ts';
import { parseInput, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
/** Review records a human note only. It has no ledger-posting or order-execution port. */
export function registerReconciliationRoutes(
  app: Hono<ApiEnv>,
  port: ReconciliationApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/execution-resolutions/preview', async (context) => {
    const input = await readJson(context, ExecutionResolutionPrepareSchema, requestBytes);
    return success(
      context,
      ExecutionResolutionPreviewSchema.parse(
        await port.resolutionPreview(input, context.get('human')),
      ),
    );
  });
  app.post('/api/human/execution-resolutions/apply', async (context) => {
    const input = await readJson(context, ExecutionResolutionApplySchema, requestBytes);
    return success(
      context,
      ExecutionResolutionRecordSchema.parse(
        await port.resolutionApply(input, context.get('human')),
      ),
    );
  });
  app.post('/api/reconciliations/:id/query', async (context) => {
    const id = parseInput(reconciliationIdSchema, context.req.param('id'));
    const input = await readJson(context, ReconciliationQuerySchema, requestBytes);
    return success(
      context,
      ReconciliationDetailSchema.parse(await port.get(id, input, context.get('human'))),
    );
  });
  app.post('/api/human/reconciliations', async (context) => {
    const input = await readJson(context, ReconciliationHumanCreateSchema, requestBytes);
    return success(
      context,
      ReconciliationDetailSchema.parse(await port.create(input, context.get('human'))),
      201,
    );
  });
  app.post('/api/human/reconciliations/:id/review', async (context) => {
    const id = parseInput(reconciliationIdSchema, context.req.param('id'));
    const input = await readJson(context, ReconciliationHumanReviewSchema, requestBytes);
    return success(
      context,
      ReconciliationDetailSchema.parse(await port.review(id, input, context.get('human'))),
    );
  });
}
