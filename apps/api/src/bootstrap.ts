import { createPhoneApp, phoneService } from './phone-listener.ts';
import {
  RemoteSettingsSchema,
  type RemoteSettings,
} from '../../../packages/contracts/src/private-mobile.ts';
import { serve } from '@hono/node-server';
import { protectHumanListener } from '../../../packages/permissions/src/local-transport.ts';
import type { HttpBindings, ServerType } from '@hono/node-server';
import { randomBytes } from 'node:crypto';
import type { Hono, Env } from 'hono';
import { snapshotWebAssets } from '../../../packages/infrastructure/src/web-assets.ts';
import {
  HTTP_REQUEST_TIMEOUT_MS,
  ServerListenSchema,
  ServerSettingsSchema,
} from '../../../packages/contracts/src/server-runtime.ts';
import type { ServerSettings } from '../../../packages/contracts/src/server-runtime.ts';
import { createTradingApi } from './app.ts';
import type { TradingApiPorts } from './ports.ts';
import type { ApiEnv } from './http.ts';
import { startServerMaintenance } from './server-maintenance.ts';
import type { ServerMaintenance, ServerMaintenancePorts } from './server-maintenance.ts';

const assetHeaders = Object.freeze({
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
});
export async function registerWebAssets<E extends Env>(app: Hono<E>, root: string): Promise<void> {
  for (const asset of await snapshotWebAssets(root)) {
    const send = (): Response =>
      new Response(asset.bytes, {
        headers: { ...assetHeaders, 'content-type': asset.mimeType },
      });
    app.get(asset.route, send);
    if (asset.route === '/index.html') app.get('/', send);
  }
}
export interface ServerHost extends ServerMaintenancePorts {
  close(): void | Promise<void>;
}
export interface RunningApiServer {
  readonly app: Hono<ApiEnv>;
  readonly server: ServerType;
  readonly origin: string;
  readonly url: string;
  close(): Promise<void>;
}
function pollInterval(settings: ServerSettings): number | null {
  const delays = [settings.strategyMonitoring, settings.scheduler, settings.orderMonitoring]
    .filter((value) => value.enabled)
    .map((value) => value.pollMs);
  return delays.length ? Math.min(...delays) : null;
}
/** Once close() starts, no peer should hold shutdown by sending part of a
 * request line or a subsequent header. Preserve every response already in flight,
 * including pipelined requests on the same HTTP/1 socket. */
function watchIncoming(server: ServerType): () => void {
  if (!('closeIdleConnections' in server)) return () => undefined;
  const responses = new Map<HttpBindings['incoming']['socket'], number>();
  let stopping = false;
  server.on('connection', (socket) => {
    if (stopping) {
      socket.destroy();
      return;
    }
    responses.set(socket, 0);
    socket.once('close', () => responses.delete(socket));
  });
  server.prependListener('request', (request, response) => {
    const socket = request.socket;
    const count = responses.get(socket);
    if (count === undefined) return;
    responses.set(socket, count + 1);
    response.once('finish', () => {
      const active = responses.get(socket);
      if (active === undefined) return;
      responses.set(socket, active - 1);
      if (stopping && active === 1 && !socket.destroyed) socket.destroySoon();
    });
  });
  return () => {
    stopping = true;
    for (const [socket, active] of responses)
      if (!active && !socket.destroyed) socket.destroySoon();
  };
}

async function closeListener(
  server: ServerType | undefined,
  stopReceiving?: () => void,
): Promise<void> {
  if (!server?.listening) return Promise.resolve();
  const ended = new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  try {
    stopReceiving?.();
    if ('closeIdleConnections' in server) server.closeIdleConnections();
  } finally {
    await ended;
  }
}

/** Own listener, timers and host lifetime. Authentication and execution remain in their ports. */
export async function startApiServer(input: {
  ports: TradingApiPorts;
  host: ServerHost;
  assetsRoot: string;
  mobile?: { remote: RemoteSettings; root: string; model: boolean; ledger: boolean };
  settings: ServerSettings;
  port?: number;
  sessionTtlMs?: number;
}): Promise<RunningApiServer> {
  const shutdown = new AbortController();
  let server: ServerType | undefined;
  let phoneServer: ServerType | undefined;
  let stopPhone: (() => void) | undefined;
  let releasePhone: (() => void) | undefined;
  let releaseListener: (() => void) | undefined;
  let stopReceiving: (() => void) | undefined;
  const active = new Set<Promise<Response>>();
  let maintenance: ServerMaintenance | undefined;
  let closing: Promise<void> | undefined;
  function close(): Promise<void> {
    if (closing) return closing;
    closing = Promise.resolve().then(async () => {
      shutdown.abort();
      const results = await Promise.allSettled([
        closeListener(server, stopReceiving),
        closeListener(phoneServer, stopPhone),
        Promise.resolve().then(() => maintenance?.stop()),
      ]);
      // The peer can disconnect before an already-running service has settled.
      // Its cancellation signal is not proof that shared storage can be closed.
      await Promise.allSettled([...active]);
      const failures: unknown[] = [];
      for (const result of results) {
        if (result.status === 'rejected') failures.push(result.reason);
      }
      if (!phoneServer?.listening) {
        try {
          releasePhone?.();
        } catch (error) {
          failures.push(error);
        }
      }
      if (!server?.listening) {
        try {
          releaseListener?.();
        } catch (error) {
          failures.push(error);
        }
      }
      try {
        await input.host.close();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length) throw new AggregateError(failures, 'Server shutdown failed.');
    });
    return closing;
  }
  try {
    const listen = ServerListenSchema.parse({ port: input.port, sessionTtlMs: input.sessionTtlMs });
    const settings = ServerSettingsSchema.parse(input.settings);
    const launchToken = randomBytes(32).toString('base64url');
    let origin = `http://127.0.0.1:${listen.port}`;
    let phone;
    if (input.mobile) {
      const { root, model, ledger } = input.mobile;
      const remote = RemoteSettingsSchema.parse(input.mobile.remote);
      const { chats, chatJobs, stockCosts } = input.ports;
      if (!chatJobs || !stockCosts) throw new Error('No mobile research or ledger service.');
      phone = phoneService(remote, { chats, jobs: chatJobs, stocks: stockCosts, model, ledger });
      const service = phone;
      shutdown.signal.addEventListener('abort', () => service.close(), { once: true });
      const api = createPhoneApp(
        remote,
        service,
        await snapshotWebAssets(root),
        input.ports.phoneAlerts?.exchange,
      );
      const mobileFetch: typeof api.fetch = (...args) => {
        const response = Promise.resolve(api.fetch(...args));
        active.add(response);
        return response.finally(() => active.delete(response));
      };
      await new Promise<void>((resolve, reject) => {
        phoneServer = serve(
          { fetch: mobileFetch, hostname: '127.0.0.1', port: remote.port },
          (info) => {
            try {
              releasePhone = protectHumanListener(info.port);
              resolve();
            } catch (error) {
              reject(error);
            }
          },
        );
        stopPhone = watchIncoming(phoneServer);
        phoneServer.once('error', reject);
        if ('requestTimeout' in phoneServer) phoneServer.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
      });
    }
    const app = createTradingApi({
      ports: phone ? { ...input.ports, phone } : input.ports,
      security: {
        origin: () => origin,
        launchToken,
        signal: shutdown.signal,
        requestBytes: settings.limits.requestBytes,
        sessionTtlMs: listen.sessionTtlMs,
      },
    });
    await registerWebAssets(app, input.assetsRoot);
    const dispatch: typeof app.fetch = (...args) => {
      const response = Promise.resolve(app.fetch(...args));
      active.add(response);
      return response.finally(() => active.delete(response));
    };
    await new Promise<void>((resolve, reject) => {
      server = serve({ fetch: dispatch, hostname: '127.0.0.1', port: listen.port }, (info) => {
        try {
          releaseListener = protectHumanListener(info.port);
          origin = `http://127.0.0.1:${info.port}`;
          resolve();
        } catch (error) {
          reject(error);
        }
      });
      stopReceiving = watchIncoming(server);
      server.once('error', reject);
    });
    if (!server) throw new Error('HTTP listener was not created.');
    if ('requestTimeout' in server) server.requestTimeout = HTTP_REQUEST_TIMEOUT_MS;
    if ('headersTimeout' in server) server.headersTimeout = 10000;
    maintenance = startServerMaintenance(input.host, pollInterval(settings), shutdown.signal);
    return { app, server, origin, url: `${origin}/auth?token=${launchToken}`, close };
  } catch (error) {
    try {
      await close();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Server startup and cleanup failed.');
    }
    throw error;
  }
}
