import type { Hono } from 'hono';
import {
  LedgerDeliveryReadRequestSchema,
  LedgerDeliveryPreviewRequestSchema,
  LedgerDeliverySaveRequestSchema,
} from '../../../../packages/contracts/src/ledger-delivery.ts';
import type { LedgerDeliveryApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerLedgerDeliveryRoutes(
  app: Hono<ApiEnv>,
  port: LedgerDeliveryApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/ledger-delivery/context', async (context) =>
    success(
      context,
      await port.context(
        await readJson(context, LedgerDeliveryReadRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-delivery/preview', async (context) =>
    success(
      context,
      await port.preview(
        await readJson(context, LedgerDeliveryPreviewRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/ledger-delivery/save', async (context) =>
    success(
      context,
      await port.save(
        await readJson(context, LedgerDeliverySaveRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
