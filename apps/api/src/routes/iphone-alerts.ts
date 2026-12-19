import type { Hono, Context } from 'hono';
import {
  type ApplePairing,
  AppleSendSchema,
  EnrollPhoneSchema,
  ReceiptCheckSchema,
} from '../../../../packages/contracts/src/phone-push.ts';
import { PushNoticeSchema } from '../../../../packages/contracts/src/notification-push.ts';
import { EmptyBodySchema } from '../../../../packages/contracts/src/api.ts';
import { ApiFailure, readJson, success, type ApiEnv } from '../http.ts';
import type { PhoneAlertPort } from '../ports.ts';

function owner(c: Context<ApiEnv>): ReturnType<typeof activeOwner> {
  const session = c.get('session');
  const { signal } = session.accountSelection.binding();
  return activeOwner(
    c.get('human'),
    session.expiresAt,
    AbortSignal.any([signal, session.controller.signal]),
  );
}
function activeOwner(
  human: ApiEnv['Variables']['human'],
  expiresAt: number,
  revoked: AbortSignal,
): ApiEnv['Variables']['human'] & { expiresAt: number; revoked: AbortSignal } {
  return { ...human, expiresAt, revoked };
}
export function registerPhoneAlerts(
  app: Hono<ApiEnv>,
  api: PhoneAlertPort | undefined,
  bytes: number,
  phoneOrigin?: (session: string) => string | null,
): void {
  function display(c: Context<ApiEnv>, view: ApplePairing): ApplePairing {
    if (view.state !== 'WAITING' || !phoneOrigin) return view;
    const origin = phoneOrigin(c.get('session').id);
    return origin ? { ...view, direct: true, phoneOrigin: origin } : view;
  }
  const port = (): PhoneAlertPort => {
    if (!api) throw new ApiFailure('PUSH_UNAVAILABLE', '本次未启用手机提醒。', 409);
    return api;
  };
  app.get('/api/human/iphone-alerts', (c) => success(c, display(c, port().state(c.get('human')))));
  app.post('/api/human/iphone-alerts/invite', async (c) => {
    await readJson(c, EmptyBodySchema, bytes);
    return success(c, display(c, port().invite(owner(c))));
  });
  app.post('/api/human/iphone-alerts/verify', async (c) => {
    const input = await readJson(c, ReceiptCheckSchema, Math.min(8192, bytes));
    return success(c, await port().verify(input, owner(c)));
  });
  app.post('/api/human/iphone-alerts/enroll', async (c) => {
    const input = await readJson(c, EnrollPhoneSchema, Math.min(8192, bytes));
    return success(c, port().enroll(input, owner(c)));
  });
  app.post('/api/human/iphone-alerts/disconnect', async (c) => {
    await readJson(c, EmptyBodySchema, bytes);
    return success(c, port().revoke(c.get('human')));
  });
  app.post('/api/human/iphone-alerts/preview', async (c) => {
    const input = await readJson(c, PushNoticeSchema, bytes);
    const view = port().preview(input, c.get('human'));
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
      throw new ApiFailure('INVALID_RESPONSE', '通知已变化。', 502);
    return success(c, view);
  });
  app.post('/api/human/iphone-alerts/send', async (c) => {
    const input = await readJson(c, AppleSendSchema, bytes);
    const result = await port().deliver(input, c.get('human'));
    if (result.id !== input.id || result.noticeRevision !== input.revision)
      throw new ApiFailure('INVALID_RESPONSE', '通知已变化。', 502);
    return success(c, result);
  });
}
