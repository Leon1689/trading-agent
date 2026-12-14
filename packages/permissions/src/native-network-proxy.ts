import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  request,
  type ClientRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
} from 'node:http';
import { connect } from 'node:net';
import { brokerHost, localTargetDenied, isLocalAddress } from './local-transport.ts';
import {
  NativeNetworkTargetsSchema,
  type NativeNetworkProxy,
  type NativeNetworkTarget,
} from '../../contracts/src/native-network.ts';

interface Connection {
  destroy(): unknown;
  once(event: 'close', listener: () => void): unknown;
}

/** The launcher denies broker destinations; this adapter only enforces its frozen grant list. */
export async function createNativeNetworkProxy(input: unknown): Promise<NativeNetworkProxy> {
  const parsed = NativeNetworkTargetsSchema.safeParse(input);
  if (!parsed.success) throw new Error('Invalid native network grants');
  // zod owns a separate copy: changing the caller's array cannot expand an active grant.
  const targets = parsed.data;
  const secret = randomBytes(24).toString('hex');
  const expected = Buffer.from('Basic ' + Buffer.from('pi:' + secret).toString('base64'));
  const sockets = new Set<Connection>();
  const requests = new Set<ClientRequest>();
  let closing: Promise<void> | undefined;

  function track(socket: Connection): void {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  }

  function authorized(req: IncomingMessage): boolean {
    const header = req.headers['proxy-authorization'];
    if (typeof header !== 'string') return false;
    const value = Buffer.from(header);
    return value.length === expected.length && timingSafeEqual(value, expected);
  }

  function destination(host: string, port: number): NativeNetworkTarget | undefined {
    const match = targets.find(
      (target) =>
        (target.host.toLowerCase() === host.toLowerCase() || target.address === host) &&
        target.port === port,
    );
    if (!match || brokerHost(match.host) || brokerHost(host)) return undefined;
    // Check at connection time as a different application process may have
    // acquired an explicitly granted port since this proxy was opened.
    if (isLocalAddress(match.address) && localTargetDenied(port)) return undefined;
    return match;
  }

  const server = createServer((req, res) => {
    if (!authorized(req)) {
      res.writeHead(407);
      res.end();
      return;
    }
    let url: URL;
    try {
      url = new URL(req.url ?? '');
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    const target = destination(url.hostname, Number(url.port || 80));
    if (url.protocol !== 'http:' || url.username || url.password || !target || closing) {
      res.writeHead(403);
      res.end('Destination not granted');
      return;
    }
    const headers: IncomingHttpHeaders = { ...req.headers, host: url.host };
    delete headers['proxy-authorization'];
    delete headers['proxy-connection'];
    const upstream = request(
      {
        host: target.address,
        port: target.port,
        method: req.method,
        path: url.pathname + url.search,
        headers,
        // Do not put proxy-owned sockets in a global pool after the proxy closes.
        agent: false,
      },
      (reply) => {
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      },
    );
    requests.add(upstream);
    upstream.once('close', () => requests.delete(upstream));
    upstream.on('socket', track);
    upstream.on('error', () => {
      if (res.headersSent) res.destroy();
      else {
        res.writeHead(502);
        res.end();
      }
    });
    req.on('aborted', () => upstream.destroy());
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    req.pipe(upstream);
  });

  server.on('connect', (req, client, head) => {
    if (!authorized(req)) {
      client.end('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
      return;
    }
    const match = /^([^:]+):([0-9]+)$/.exec(req.url ?? '');
    const target = match?.[1] ? destination(match[1], Number(match[2])) : undefined;
    if (!target || closing) {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect({ host: target.address, port: target.port }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    track(upstream);
    upstream.once('close', () => client.destroy());
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
    client.on('close', () => upstream.destroy());
  });
  server.on('connection', track);
  await new Promise<void>((resolve, reject) => {
    function failed(error: Error): void {
      reject(error);
    }
    server.once('error', failed);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', failed);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Native proxy has no loopback address');
  }
  return {
    port: address.port,
    url: `http://pi:${secret}@127.0.0.1:${address.port}`,
    close: () => {
      if (!closing) {
        closing = new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
          for (const upstream of requests) upstream.destroy();
          for (const socket of sockets) socket.destroy();
        });
      }
      return closing;
    },
  };
}
