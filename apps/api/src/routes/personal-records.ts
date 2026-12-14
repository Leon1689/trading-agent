import type { Hono } from 'hono';
import {
  PersonalRecordQuerySchema,
  PersonalRecordPrepareSchema,
  PersonalRecordConfirmSchema,
} from '../../../../packages/contracts/src/personal-records.ts';
import type { PersonalRecordApiPort } from '../ports.ts';
import { readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
export function registerPersonalRecordRoutes(
  app: Hono<ApiEnv>,
  port: PersonalRecordApiPort,
  requestBytes: number,
): void {
  app.post('/api/human/personal-records/query', async (context) =>
    success(
      context,
      await port.list(
        await readJson(context, PersonalRecordQuerySchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/personal-records/preview', async (context) =>
    success(
      context,
      await port.prepare(
        await readJson(context, PersonalRecordPrepareSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/personal-records/export', async (context) =>
    success(
      context,
      await port.export(
        await readJson(context, PersonalRecordConfirmSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/human/personal-records/remove', async (context) =>
    success(
      context,
      await port.remove(
        await readJson(context, PersonalRecordConfirmSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
