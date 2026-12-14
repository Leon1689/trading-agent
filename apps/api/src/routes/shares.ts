import { bindChatAccount } from './chat-context.ts';
import type { Hono } from 'hono';
import { z } from 'zod';
import { ResourceIdSchema, RevisionBodySchema } from '../../../../packages/contracts/src/api.ts';
import {
  ShareCreateInputSchema,
  SharePreviewInputSchema,
} from '../../../../packages/contracts/src/share-preview.ts';
import { parseInput, readJson, success, ApiFailure } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { ShareApiPort } from '../ports.ts';

export function registerShareRoutes(
  app: Hono<ApiEnv>,
  shares: ShareApiPort,
  requestBytes: number,
): void {
  app.post('/api/shares/preview', async (context) =>
    success(
      context,
      await shares.preview(
        await readJson(context, SharePreviewInputSchema, requestBytes),
        bindChatAccount(context).human,
      ),
    ),
  );
  app.post('/api/shares', async (context) =>
    success(
      context,
      await shares.create(
        await readJson(context, ShareCreateInputSchema, requestBytes),
        bindChatAccount(context).human,
      ),
      201,
    ),
  );
  app.get('/api/shares', async (context) =>
    success(context, await shares.list(context.get('human'))),
  );
  app.post('/api/shares/:id/revoke', async (context) => {
    const input = await readJson(context, RevisionBodySchema, requestBytes);
    return success(
      context,
      await shares.revoke(
        parseInput(ResourceIdSchema, context.req.param('id')),
        input.revision,
        context.get('human'),
      ),
    );
  });
}

/** Public only to a holder of this expiring local-link token; still subject to the loopback Host boundary. */
export function registerPublicShareRoute(app: Hono<ApiEnv>, shares: ShareApiPort): void {
  const schema = z.object({
    title: z.string(),
    content: z.string(),
    expiresAt: z.string(),
    mode: z.literal('LOCAL_LINK_SNAPSHOT'),
  });
  const escape = (text: string): string =>
    text.replace(
      /[&<>"']/g,
      (character) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
        character,
    );
  app.get('/share/:token', async (context) => {
    parseInput(z.literal(''), new URL(context.req.url).search);
    const token = parseInput(z.string().regex(/^[A-Za-z0-9_-]{43}$/), context.req.param('token'));
    const result = schema.safeParse(await shares.readPublic(token));
    if (!result.success) throw new ApiFailure('INVALID_RESPONSE', '分享内容格式无效。', 502);
    const { title, content, expiresAt } = result.data;
    return new Response(
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title></head><body><main><h1>${escape(title)}</h1><p>本机只读分享快照 · 到期 ${escape(expiresAt)}</p><pre>${escape(content)}</pre></main></body></html>`,
      {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'referrer-policy': 'no-referrer',
          'x-frame-options': 'DENY',
          'x-content-type-options': 'nosniff',
          'content-security-policy':
            "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
        },
      },
    );
  });
}
