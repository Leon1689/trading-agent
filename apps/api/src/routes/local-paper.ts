import { randomBytes } from 'node:crypto';
import type { Hono } from 'hono';
import {
  localAccountCreateSchema,
  localOrderInputSchema,
  localPreviewSchema,
  localIdSchema,
  localRevisionSchema,
  localFillInputSchema,
  localPaperConfirmInputSchema,
  localPaperChallengeSchema,
} from '../../../../packages/contracts/src/local-paper.ts';
import { ApiFailure, parseInput, readJson, success } from '../http.ts';
import type { ApiEnv } from '../http.ts';
import type { LocalPaperApiPort } from '../ports.ts';

export function registerLocalPaperRoutes(
  app: Hono<ApiEnv>,
  paper: LocalPaperApiPort,
  requestBytes: number,
  now: () => number,
): void {
  const pending = new Map<
    string,
    { id: string; sessionId: string; token: string; expiresAt: number }
  >();
  app.get('/api/local-paper/status', async (c) => success(c, await paper.status(c.get('human'))));
  app.get('/api/local-paper/accounts', async (c) =>
    success(c, await paper.accounts(c.get('human'))),
  );
  app.post('/api/local-paper/accounts', async (c) =>
    success(
      c,
      await paper.createAccount(
        await readJson(c, localAccountCreateSchema, requestBytes),
        c.get('human'),
      ),
      201,
    ),
  );
  app.get('/api/local-paper/accounts/:id/orders', async (c) =>
    success(c, await paper.orders(parseInput(localIdSchema, c.req.param('id')), c.get('human'))),
  );
  app.post('/api/human/local-paper/preview', async (c) => {
    for (const [key, value] of pending) if (value.expiresAt <= now()) pending.delete(key);
    if (pending.size >= 100)
      throw new ApiFailure('CHALLENGE_LIMIT', 'Too many pending simulations.', 429);
    const human = c.get('human');
    const value = await paper.preview(
      await readJson(c, localOrderInputSchema, requestBytes),
      human,
    );
    human.signal.throwIfAborted();
    const preview = localPreviewSchema.safeParse(value);
    if (!preview.success)
      throw new ApiFailure('INVALID_RESPONSE', 'Invalid local simulation preview.', 502);
    const expiresAt = Math.min(
      Date.parse(preview.data.expiresAt),
      now() + 120000,
      c.get('session').expiresAt,
    );
    if (expiresAt <= now()) throw new ApiFailure('STALE_PREVIEW', 'Preview already expired.', 409);
    const challengeId = randomBytes(32).toString('base64url');
    pending.set(challengeId, {
      id: preview.data.id,
      sessionId: human.humanSessionId,
      token: preview.data.confirmationToken,
      expiresAt,
    });
    const data = localPaperChallengeSchema.parse({
      id: preview.data.id,
      challengeId,
      expiresAt: new Date(expiresAt).toISOString(),
      order: preview.data.order,
      synthetic: true,
    });
    return c.json({ ok: true, data, traceId: c.get('traceId') });
  });
  app.post('/api/human/local-paper/:id/confirm', async (c) => {
    const id = parseInput(localIdSchema, c.req.param('id'));
    const input = await readJson(c, localPaperConfirmInputSchema, requestBytes);
    const human = c.get('human');
    const challenge = pending.get(input.challengeId);
    if (
      !challenge ||
      challenge.id !== id ||
      challenge.sessionId !== human.humanSessionId ||
      challenge.expiresAt <= now()
    )
      throw new ApiFailure(
        'CONFIRMATION_REQUIRED',
        'A current confirmation from this browser session is required.',
        403,
      );
    human.signal.throwIfAborted();
    pending.delete(input.challengeId);
    return success(c, await paper.confirm({ id, confirmationToken: challenge.token }, human));
  });
  app.post('/api/human/local-paper/:id/cancel', async (c) => {
    const id = parseInput(localIdSchema, c.req.param('id'));
    const input = await readJson(c, localRevisionSchema.omit({ id: true }), requestBytes);
    for (const [key, value] of pending) if (value.id === id) pending.delete(key);
    return success(c, await paper.cancel({ id, ...input }, c.get('human')));
  });
  app.post('/api/human/local-paper/:id/fills', async (c) => {
    const id = parseInput(localIdSchema, c.req.param('id'));
    const input = await readJson(c, localFillInputSchema.omit({ id: true }), requestBytes);
    return success(c, await paper.fill({ id, ...input }, c.get('human')), 201);
  });
}
