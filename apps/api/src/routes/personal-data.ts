import type { Hono } from 'hono';
import {
  PersonalDataPrepareSchema,
  PersonalDataConfirmSchema,
} from '../../../../packages/contracts/src/personal-data.ts';
import type { PersonalDataApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerPersonalDataRoutes(
  app: Hono<ApiEnv>,
  port: PersonalDataApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/personal-data/preview', async (context) =>
    success(
      context,
      await port.prepare(
        await readJson(context, PersonalDataPrepareSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/personal-data/export', async (context) =>
    success(
      context,
      await port.export(
        await readJson(context, PersonalDataConfirmSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/personal-data/clear', async (context) =>
    success(
      context,
      await port.clear(
        await readJson(context, PersonalDataConfirmSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
