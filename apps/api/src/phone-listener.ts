import { Hono, type Context } from 'hono';
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { PrivateMobileService } from '../../../packages/application/src/private-mobile.ts';
import { decodeWireJson } from '../../../packages/contracts/src/wire-json.ts';
import {
  PhoneEmptySchema,
  PhoneCostRequestSchema,
  PhoneQuestionSchema,
  PhoneLookupSchema,
  RemoteSettingsSchema,
  type RemoteSettings,
} from '../../../packages/contracts/src/private-mobile.ts';
import type { PhoneAlertExchange } from '../../../packages/application/src/phone-alerts.ts';
import {
  ClaimCodeSchema,
  ClaimedInviteSchema,
  EncryptedReplySchema,
  ReceivedCodeSchema,
} from '../../../packages/contracts/src/phone-push.ts';
import type { TradingApiPorts } from './ports.ts';

export const phoneAssets = [
  '/index.html',
  '/mobile.css',
  '/mobile.js',
  '/mobile-worker.js',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
] as const;
interface Asset {
  route: string;
  bytes: Uint8Array<ArrayBuffer>;
  mimeType: string;
}
const cookie = '__Host-tradingMobile';
const failure = (status: number): Response =>
  Response.json({ error: 'MOBILE_UNAVAILABLE' }, { status });
const digest = (value: string): string => createHash('sha256').update(value).digest('hex');
class InputError extends Error {}
async function parse<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const cap = 36000;
  const reader = c.req.raw.body?.getReader();
  if (!reader || Number(c.req.header('content-length')) > cap) throw new InputError();
  let n = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      n += next.value.length;
      if (n > cap) throw new InputError();
      chunks.push(next.value);
    }
    return schema.parse(decodeWireJson(Buffer.concat(chunks)));
  } catch {
    throw new InputError();
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
const transferCookie = '__Host-tradingAlert';
function peer(c: Context, name = cookie): string | undefined {
  const parts = (c.req.header('cookie') ?? '')
    .split(';')
    .map((v) => v.trim())
    .filter((v) => v.startsWith(name + '='));
  if (!parts.length) return;
  const token = parts[0]!.slice(name.length + 1);
  if (parts.length !== 1 || !/^[-\w]{43}$/.test(token)) throw new InputError();
  return digest(token);
}
function setCookie(c: Context, token: string, name = cookie): void {
  c.header(
    'Set-Cookie',
    name +
      '=' +
      token +
      '; Path=/; Max-Age=' +
      (token ? (name === transferCookie ? '300' : '28800') : '0') +
      '; HttpOnly; Secure; SameSite=Strict',
  );
}
type PhonePorts = {
  chats: Pick<TradingApiPorts['chats'], 'create'>;
  jobs: Pick<NonNullable<TradingApiPorts['chatJobs']>, 'read' | 'start'>;
  stocks: Pick<NonNullable<TradingApiPorts['stockCosts']>, 'view'>;
  model: boolean;
  ledger: boolean;
};
export function phoneService(settings: RemoteSettings, ports: PhonePorts): PrivateMobileService {
  return new PrivateMobileService({
    origin: settings.origin,
    model: ports.model,
    ledger: ports.ledger,
    now: Date.now,
    createId: randomUUID,
    newCode: () => String(randomInt(100000000)).padStart(8, '0'),
    create: (input, context) => ports.chats.create(input, context),
    start: (id, input, context) => ports.jobs.start(id, input, context),
    read: (input, context) => ports.jobs.read(input, context),
    costs: (query, context) => ports.stocks.view(query, context),
  });
}
/** A separate application with no desktop route forwarding. Serve provides identity, not approval. */
export function createPhoneApp(
  raw: RemoteSettings,
  service: PrivateMobileService,
  assets: readonly Asset[],
  exchange?: PhoneAlertExchange,
): Hono {
  const settings = RemoteSettingsSchema.parse(raw);
  const host = new URL(settings.origin).host;
  const app = new Hono();
  app.onError((error) => {
    if (error instanceof InputError) return failure(400);
    const status = 'status' in error ? error.status : 500;
    return failure(status === 403 || status === 409 || status === 429 ? status : 503);
  });
  app.use('*', async (c, next) => {
    const url = new URL(c.req.url);
    const origin = c.req.header('origin');
    const forwarded = c.req.header('x-forwarded-host');
    const site = c.req.header('sec-fetch-site');
    c.header('cache-control', 'no-store, private');
    c.header(
      'content-security-policy',
      "default-src 'none'; connect-src 'self'; script-src 'self'; img-src 'self'; style-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    );
    c.header('x-frame-options', 'DENY');
    c.header('referrer-policy', 'no-referrer');
    c.header('x-content-type-options', 'nosniff');
    if (
      url.search ||
      url.hash ||
      c.req.header('host') !== host ||
      url.host !== host ||
      (forwarded !== undefined && forwarded !== host) ||
      c.req.header('tailscale-user-login') !== settings.login ||
      (origin !== undefined && origin !== settings.origin)
    )
      return failure(403);
    if (c.req.method === 'POST') {
      if (
        origin !== settings.origin ||
        (site !== undefined && site !== 'same-origin') ||
        c.req.header('x-trading-mobile') !== '1' ||
        !/^application\/json(?:;\s*charset=utf-8)?$/i.test(c.req.header('content-type') ?? '')
      )
        return failure(403);
    } else if (!['GET', 'HEAD'].includes(c.req.method)) return failure(405);
    await next();
  });
  for (const route of phoneAssets) {
    const asset = assets.find((a) => a.route === route);
    if (!asset) throw new Error('Build the private mobile assets first.');
    const send = (c: Context): Response => {
      c.header('content-type', asset.mimeType);
      return c.body(asset.bytes);
    };
    app.get(route, send);
    if (route === '/index.html') app.get('/', send);
  }
  // Only the two hand-off messages cross this boundary. This cookie cannot create a research grant.
  if (exchange) {
    app.post('/phone/alerts/invite', async (c) => {
      const { code } = await parse(c, ClaimCodeSchema);
      const token = randomBytes(32).toString('base64url');
      const result = ClaimedInviteSchema.parse(exchange.claim(code, digest(token)));
      setCookie(c, token, transferCookie);
      return c.json(result);
    });
    app.post('/phone/alerts/receipt', async (c) => {
      const device = peer(c, transferCookie);
      if (!device) return failure(403);
      const { reply } = await parse(c, EncryptedReplySchema);
      const result = ReceivedCodeSchema.parse(exchange.deposit(reply, device));
      setCookie(c, '', transferCookie);
      return c.json(result);
    });
  }
  app.post('/phone/state', async (c) => {
    await parse(c, PhoneEmptySchema);
    return c.json(service.status(peer(c)));
  });
  app.post('/phone/request', async (c) => {
    await parse(c, PhoneEmptySchema);
    const current = service.status(peer(c));
    if (current.state !== 'UNPAIRED') return c.json(current);
    const token = randomBytes(32).toString('base64url');
    const result = service.request(digest(token));
    setCookie(c, token);
    return c.json(result);
  });
  app.post('/phone/disconnect', async (c) => {
    await parse(c, PhoneEmptySchema);
    const device = peer(c);
    if (device) service.leave(device);
    setCookie(c, '');
    return c.json({ state: 'UNPAIRED' });
  });
  app.post('/phone/ask', async (c) =>
    c.json(await service.ask(peer(c) ?? '', await parse(c, PhoneQuestionSchema))),
  );
  app.post('/phone/result', async (c) =>
    c.json(await service.read(peer(c) ?? '', (await parse(c, PhoneLookupSchema)).requestId)),
  );
  app.post('/phone/costs', async (c) =>
    c.json(await service.costs(peer(c) ?? '', await parse(c, PhoneCostRequestSchema))),
  );
  app.notFound(() => failure(404));
  return app;
}
