import type { Hono } from 'hono';
import {
  PushChannelSchema,
  PushNoticeSchema,
  PushSendSchema,
  PushResultSchema,
  PushReviewSchema,
} from '../../../../packages/contracts/src/notification-push.ts';
import { ApiFailure, parseResponse, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { NotificationPushApiPort } from '../ports.ts';

export function registerNotificationPushRoutes(
  app: Hono<ApiEnv>,
  port: NotificationPushApiPort,
  bytes: number,
): void {
  app.get('/api/inbox/push', async (c) =>
    success(c, parseResponse(PushChannelSchema, await port.channel(c.get('human')))),
  );
  app.post('/api/human/notification-push/preview', async (c) => {
    const input = await readJson(c, PushNoticeSchema, bytes);
    const view = parseResponse(PushReviewSchema, await port.preview(input, c.get('human')));
    const id =
      view.status === 'READY'
        ? view.permit.id
        : view.status === 'RECORDED'
          ? view.result.id
          : view.id;
    if (
      id !== input.id ||
      (view.status === 'READY' && view.permit.revision !== input.revision) ||
      (view.status === 'RECORDED' && view.result.noticeRevision > input.revision)
    )
      throw new ApiFailure('INVALID_RESPONSE', 'Notification identity changed.', 502);
    return success(c, view);
  });
  app.post('/api/human/notification-push/send', async (c) => {
    const input = await readJson(c, PushSendSchema, bytes);
    const result = parseResponse(PushResultSchema, await port.deliver(input, c.get('human')));
    if (result.id !== input.id || result.noticeRevision !== input.revision)
      throw new ApiFailure('INVALID_RESPONSE', 'Notification identity changed.', 502);
    return success(c, result);
  });
}
