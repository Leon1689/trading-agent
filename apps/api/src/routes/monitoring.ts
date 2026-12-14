import type { Hono } from 'hono';
import {
  EmptyBodySchema,
  JobConfigureSchema,
  JobUpdateSchema,
  OrderWatchSchema,
  ProfileUpdateSchema,
  ResourceIdSchema,
} from '../../../../packages/contracts/src/api.ts';
import { alertInputSchema, alertUpdateSchema } from '../../../../packages/contracts/src/alerts.ts';
import { parseInput, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { MonitoringApiPort, ProfileApiPort } from '../ports.ts';

export function registerMonitoringRoutes(
  app: Hono<ApiEnv>,
  monitoring: MonitoringApiPort,
  requestBytes: number,
): void {
  app.get('/api/monitoring', async (context) =>
    success(context, await monitoring.status(context.get('human'))),
  );
  app.post('/api/monitoring/alerts', async (context) =>
    success(
      context,
      await monitoring.createAlert(
        await readJson(context, alertInputSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.patch('/api/monitoring/alerts/:id', async (context) =>
    success(
      context,
      await monitoring.updateAlert(
        parseInput(ResourceIdSchema, context.req.param('id')),
        await readJson(context, alertUpdateSchema.omit({ id: true }), requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/monitoring/alerts/:id/evaluate', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    return success(
      context,
      await monitoring.evaluateAlert(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    );
  });
  app.put('/api/monitoring/orders/:id', async (context) =>
    success(
      context,
      await monitoring.watchOrder(
        parseInput(ResourceIdSchema, context.req.param('id')),
        await readJson(context, OrderWatchSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/monitoring/jobs', async (context) =>
    success(
      context,
      await monitoring.configureJob(
        await readJson(context, JobConfigureSchema, requestBytes),
        context.get('human'),
      ),
      201,
    ),
  );
  app.patch('/api/monitoring/jobs/:id', async (context) =>
    success(
      context,
      await monitoring.updateJob(
        parseInput(ResourceIdSchema, context.req.param('id')),
        await readJson(context, JobUpdateSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
  app.post('/api/monitoring/jobs/:id/run', async (context) => {
    await readJson(context, EmptyBodySchema, requestBytes);
    return success(
      context,
      await monitoring.runJob(
        parseInput(ResourceIdSchema, context.req.param('id')),
        context.get('human'),
      ),
    );
  });
}

export function registerProfileRoutes(
  app: Hono<ApiEnv>,
  profile: ProfileApiPort,
  requestBytes: number,
): void {
  app.get('/api/profile', async (context) =>
    success(context, await profile.get(context.get('human'))),
  );
  app.patch('/api/profile', async (context) =>
    success(
      context,
      await profile.update(
        await readJson(context, ProfileUpdateSchema, requestBytes),
        context.get('human'),
      ),
    ),
  );
}
