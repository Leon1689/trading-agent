import type { Hono } from 'hono';
import type { PrivateMobileService } from '../../../../packages/application/src/private-mobile.ts';
import {
  LinkPhoneSchema,
  RevokePhoneSchema,
  type PhoneAdmin,
} from '../../../../packages/contracts/src/private-mobile.ts';
import { ApiFailure, readJson, success, type ApiEnv } from '../http.ts';

type Controls = Pick<PrivateMobileService, 'admin' | 'approve' | 'revoke'>;
const off: PhoneAdmin = {
  enabled: false,
  model: false,
  ledger: false,
  linked: false,
  pending: false,
  permissions: null,
  origin: null,
  expiresAt: null,
  remaining: 0,
  revision: 0,
};
export function registerPhoneLink(
  app: Hono<ApiEnv>,
  phone: Controls | undefined,
  limit: number,
): void {
  app.get('/api/human/mobile', (ctx) => success(ctx, phone?.admin(ctx.get('session').id) ?? off));
  app.post('/api/human/mobile/link', async (ctx) => {
    const input = await readJson(ctx, LinkPhoneSchema, limit);
    if (!phone) throw new ApiFailure('PHONE_OFF', '手机专用端口尚未启用。', 409);
    const session = ctx.get('session');
    const bound = session.accountSelection.binding();
    ctx.get('human').signal.throwIfAborted();
    return success(
      ctx,
      phone.approve(input, {
        selection: bound.selection,
        sessionId: session.id,
        expiresAt: session.expiresAt,
        revoked: AbortSignal.any([bound.signal, session.controller.signal]),
      }),
    );
  });
  app.post('/api/human/mobile/revoke', async (ctx) => {
    const input = await readJson(ctx, RevokePhoneSchema, limit);
    if (!phone) throw new ApiFailure('PHONE_OFF', '手机专用端口尚未启用。', 409);
    ctx.get('human').signal.throwIfAborted();
    return success(ctx, phone.revoke(input.revision, ctx.get('session').id));
  });
}
