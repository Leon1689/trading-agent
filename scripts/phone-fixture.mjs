import { createServer } from 'node:net';
import { request } from 'node:http';
export const origin = 'https://desk.example.ts.net';
export const login = 'synthetic@example.invalid';
export async function freePort() {
  const target = createServer();
  await new Promise((ok, fail) => {
    target.listen(0, '127.0.0.1', ok);
    target.once('error', fail);
  });
  const port = target.address().port;
  await new Promise((ok) => target.close(ok));
  return port;
}
export function privateHop(port, path, init = {}) {
  return new Promise((done, fail) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: init.method ?? 'POST',
        headers: {
          host: new URL(origin).host,
          origin,
          'x-trading-mobile': '1',
          'tailscale-user-login': login,
          'content-type': 'application/json',
          ...init.headers,
        },
        timeout: 12000,
      },
      (r) => {
        const bytes = [];
        r.on('data', (chunk) => bytes.push(chunk));
        r.on('end', () =>
          done({ status: r.statusCode, headers: r.headers, body: Buffer.concat(bytes) }),
        );
      },
    );
    req.on('error', fail);
    req.on('timeout', () => req.destroy(new Error('private listener timed out')));
    req.end(init.method === 'GET' ? undefined : (init.body ?? '{}'));
  });
}
