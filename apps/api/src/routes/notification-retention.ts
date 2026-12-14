import type { Hono } from 'hono';
import {
  NotificationPolicySchema,
  NotificationQuerySchema,
  NotificationPageSchema,
  RetentionPreviewSchema,
  RetentionApplySchema,
  RetentionApplyResultSchema,
  RetentionNoticeSchema,
} from '../../../../packages/contracts/src/notification-retention.ts';
import { ResourceIdSchema, RevisionBodySchema } from '../../../../packages/contracts/src/api.ts';
import { parseInput, parseQuery, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { NotificationRetentionApiPort } from '../ports.ts';

export function registerNotificationRetentionRoutes(
  app: Hono<ApiEnv>,
  port: NotificationRetentionApiPort,
  bytes: number,
): void {
  app.get('/api/inbox/notices', async (c) =>
    success(
      c,
      NotificationPageSchema.parse(
        await port.list(parseQuery(c, NotificationQuerySchema), c.get('human')),
      ),
    ),
  );
  app.get('/api/inbox/retention', async (c) =>
    success(c, NotificationPolicySchema.parse(await port.policy(c.get('human')))),
  );
  app.patch('/api/inbox/retention', async (c) =>
    success(
      c,
      NotificationPolicySchema.parse(
        await port.configure(await readJson(c, NotificationPolicySchema, bytes), c.get('human')),
      ),
    ),
  );
  app.get('/api/inbox/retention/preview', async (c) =>
    success(c, RetentionPreviewSchema.parse(await port.preview(c.get('human')))),
  );
  app.post('/api/inbox/retention/archive', async (c) =>
    success(
      c,
      RetentionApplyResultSchema.parse(
        await port.apply(await readJson(c, RetentionApplySchema, bytes), c.get('human')),
      ),
    ),
  );
  app.post('/api/inbox/notices/:id/restore', async (c) => {
    const id = parseInput(ResourceIdSchema, c.req.param('id'));
    const body = await readJson(c, RevisionBodySchema, bytes);
    return success(
      c,
      RetentionNoticeSchema.parse(
        await port.restore({ id, revision: body.revision }, c.get('human')),
      ),
    );
  });
}
