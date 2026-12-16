import type { Hono } from 'hono';
import {
  LongOptionReadRequestSchema,
  LongOptionPreviewRequestSchema,
  LongOptionSaveRequestSchema,
} from '../../../../packages/contracts/src/long-options.ts';
import type { LongOptionApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerLongOptionRoutes(
  app: Hono<ApiEnv>,
  port: LongOptionApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/long-options/context', async (context) =>
    success(
      context,
      await port.context(
        await readJson(context, LongOptionReadRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/long-options/preview', async (context) =>
    success(
      context,
      await port.preview(
        await readJson(context, LongOptionPreviewRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/long-options/save', async (context) =>
    success(
      context,
      await port.save(
        await readJson(context, LongOptionSaveRequestSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
